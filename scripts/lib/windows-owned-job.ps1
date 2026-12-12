#Requires -Version 7.0
param([Parameter(Mandatory=$true)][string]$Payload)
$ErrorActionPreference = 'Stop'
$request = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($Payload)) | ConvertFrom-Json

# A new, unnamed Job atomically contains only the suspended process created
# below and its descendants. Its handle is private; breakaway is disabled.
Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading.Tasks;

public static class SahayOwnedJob {
  [StructLayout(LayoutKind.Sequential)] struct BasicLimit {
    public long ProcessTime,JobTime; public uint Flags; public UIntPtr MinSet,MaxSet;
    public uint ActiveLimit; public UIntPtr Affinity; public uint Priority,Scheduling;
  }
  [StructLayout(LayoutKind.Sequential)] struct IoCounters { public ulong A,B,C,D,E,F; }
  [StructLayout(LayoutKind.Sequential)] struct ExtendedLimit {
    public BasicLimit Basic; public IoCounters Io; public UIntPtr ProcessMemory,JobMemory,PeakProcessMemory,PeakJobMemory;
  }
  [StructLayout(LayoutKind.Sequential)] struct Accounting {
    public long User,Kernel,PeriodUser,PeriodKernel;
    public uint PageFaults,Total,Active,Terminated;
  }
  [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)] struct Startup {
    public uint Size; public string Reserved,Desktop,Title; public uint X,Y,Width,Height,XChars,YChars,Fill,Flags;
    public ushort Show,ReservedSize; public IntPtr ReservedData,Input,Output,Error;
  }
  [StructLayout(LayoutKind.Sequential)] struct ExtendedStartup { public Startup Startup; public IntPtr Attributes; }
  [StructLayout(LayoutKind.Sequential)] struct ProcessInfo { public IntPtr Process,Thread; public uint Pid,Tid; }
  [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern IntPtr CreateJobObject(IntPtr attributes,string name);
  [DllImport("kernel32.dll",SetLastError=true)] static extern bool SetHandleInformation(IntPtr handle,uint mask,uint flags);
  [DllImport("kernel32.dll",SetLastError=true)] static extern bool SetInformationJobObject(IntPtr job,int kind,ref ExtendedLimit info,uint size);
  [DllImport("kernel32.dll",SetLastError=true)] static extern bool QueryInformationJobObject(IntPtr job,int kind,out Accounting info,uint size,IntPtr length);
  [DllImport("kernel32.dll",SetLastError=true)] static extern bool InitializeProcThreadAttributeList(IntPtr list,int count,uint flags,ref IntPtr size);
  [DllImport("kernel32.dll",SetLastError=true)] static extern bool UpdateProcThreadAttribute(IntPtr list,uint flags,IntPtr attribute,IntPtr value,IntPtr size,IntPtr previous,IntPtr returned);
  [DllImport("kernel32.dll")] static extern void DeleteProcThreadAttributeList(IntPtr list);
  [DllImport("kernel32.dll",SetLastError=true)] static extern bool TerminateJobObject(IntPtr job,uint code);
  [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern bool CreateProcess(string application,StringBuilder command,IntPtr processAttributes,IntPtr threadAttributes,bool inherit,uint flags,IntPtr environment,string cwd,ref ExtendedStartup startup,out ProcessInfo info);
  [DllImport("kernel32.dll",SetLastError=true)] static extern uint ResumeThread(IntPtr thread);
  [DllImport("kernel32.dll",SetLastError=true)] static extern uint WaitForSingleObject(IntPtr handle,uint milliseconds);
  [DllImport("kernel32.dll",SetLastError=true)] static extern bool GetExitCodeProcess(IntPtr process,out uint code);
  [DllImport("kernel32.dll")] static extern IntPtr GetStdHandle(int kind);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);

  static void Check(bool ok,string step) { if(!ok)throw new Win32Exception(Marshal.GetLastWin32Error(),step); }
  static uint Active(IntPtr job) {
    Accounting count; Check(QueryInformationJobObject(job,1,out count,(uint)Marshal.SizeOf(typeof(Accounting)),IntPtr.Zero),"Query owned Job"); return count.Active;
  }
  static void Record(string stage,uint pid,uint active,uint childExit,int exitCode,bool forced) {
    Console.WriteLine("{\"kind\":\"owned_windows_job\",\"stage\":\""+stage+"\",\"rootPid\":"+pid+",\"active\":"+active+",\"childExit\":"+childExit+",\"exitCode\":"+exitCode+",\"forced\":"+(forced?"true":"false")+"}");
  }
  // CommandLineToArgvW-compatible quoting; arguments never enter a shell.
  static string Quote(string value) {
    var result=new StringBuilder("\""); int slashes=0;
    foreach(char c in value) {
      if(c=='\\'){slashes++;continue;}
      if(c=='\"'){result.Append('\\',slashes*2+1);result.Append(c);slashes=0;continue;}
      result.Append('\\',slashes);slashes=0;result.Append(c);
    }
    result.Append('\\',slashes*2);return result.Append('"').ToString();
  }
  static bool Drain(IntPtr job,int milliseconds) {
    var clock=Stopwatch.StartNew();
    while(Active(job)!=0&&clock.ElapsedMilliseconds<milliseconds)System.Threading.Thread.Sleep(25);
    return Active(job)==0;
  }
  public static int Run(string executable,string[] args,string cwd,int budgetMs,bool failAssignment) {
    IntPtr job=IntPtr.Zero,attributes=IntPtr.Zero,jobList=IntPtr.Zero; var child=new ProcessInfo(); bool created=false,attributesReady=false,forced=false,exitKnown=false;
    uint childExit=1; int result=1;
    try {
      job=CreateJobObject(IntPtr.Zero,null);Check(job!=IntPtr.Zero,"Create owned Job");
      Check(SetHandleInformation(job,1,0),"Keep owned Job handle private");
      var limits=new ExtendedLimit();limits.Basic.Flags=0x00002000; // KILL_ON_JOB_CLOSE only
      Check(SetInformationJobObject(job,9,ref limits,(uint)Marshal.SizeOf(typeof(ExtendedLimit))),"Set owned Job limits");
      var command=new StringBuilder(Quote(executable));foreach(string arg in args)command.Append(' ').Append(Quote(arg));
      IntPtr attributeBytes=IntPtr.Zero;
      InitializeProcThreadAttributeList(IntPtr.Zero,1,0,ref attributeBytes);
      if(attributeBytes==IntPtr.Zero)throw new Win32Exception(Marshal.GetLastWin32Error(),"Size atomic owned Job attributes");
      attributes=Marshal.AllocHGlobal(attributeBytes);
      Check(InitializeProcThreadAttributeList(attributes,1,0,ref attributeBytes),"Initialize atomic owned Job attributes");
      attributesReady=true;
      jobList=Marshal.AllocHGlobal(IntPtr.Size);Marshal.WriteIntPtr(jobList,job);
      Check(UpdateProcThreadAttribute(attributes,0,new IntPtr(0x0002000D),jobList,new IntPtr(IntPtr.Size),IntPtr.Zero,IntPtr.Zero),"Set atomic owned Job membership");
      var startup=new ExtendedStartup();startup.Startup.Size=(uint)Marshal.SizeOf(typeof(ExtendedStartup));startup.Startup.Flags=0x100;startup.Attributes=attributes;
      startup.Startup.Input=GetStdHandle(-10);startup.Startup.Output=GetStdHandle(-11);startup.Startup.Error=GetStdHandle(-12);
      // JOB_LIST associates the Job at creation before initial thread execution.
      // Windows10+ is required; unsupported creation fails without a fallback.
      Check(CreateProcess(executable,command,IntPtr.Zero,IntPtr.Zero,true,0x00000004|0x08000000|0x00080000,IntPtr.Zero,cwd,ref startup,out child),"Create atomically contained suspended runner");created=true;
      if(failAssignment)throw new InvalidOperationException("Synthetic contained pre-resume failure");
      if(ResumeThread(child.Thread)==UInt32.MaxValue)throw new Win32Exception(Marshal.GetLastWin32Error(),"Resume owned runner");
      Record("assigned",child.Pid,Active(job),childExit,result,false);
      var control=Task.Run(()=>Console.In.ReadLine());var clock=Stopwatch.StartNew();
      while(true) {
        uint state=WaitForSingleObject(child.Process,100);
        if(state==0)break;
        if(state!=0x102)throw new Win32Exception(Marshal.GetLastWin32Error(),"Wait for owned runner");
        if(control.IsCompleted||clock.ElapsedMilliseconds>=budgetMs) {
          result=control.IsCompleted?130:124;forced=true;
          Record("stop_requested",child.Pid,Active(job),childExit,result,true);
          Check(TerminateJobObject(job,(uint)result),"Terminate owned Job");
          if(WaitForSingleObject(child.Process,10000)!=0)throw new InvalidOperationException("Owned runner exit unconfirmed");
          break;
        }
      }
      Check(GetExitCodeProcess(child.Process,out childExit),"Read owned runner exit");
      exitKnown=true;
      if(!forced)result=unchecked((int)childExit);
      Record("root_exited",child.Pid,Active(job),childExit,result,forced);
      if(!Drain(job,5000)) {
        forced=true;Record("leftover_detected",child.Pid,Active(job),childExit,result,true);
        Check(TerminateJobObject(job,1),"Reap remaining owned Job members");
        if(!Drain(job,10000))throw new InvalidOperationException("Owned Job drain unconfirmed");
      }
      Record("complete",child.Pid,Active(job),childExit,result,forced);
      return result;
    } catch(Exception error) {
      Console.Error.WriteLine("Owned Job failure: "+error.Message);
      int failureExit=exitKnown&&childExit!=0?unchecked((int)childExit):forced&&result!=0?result:1;
      if(created) {
        try {
          Check(TerminateJobObject(job,(uint)failureExit),"Clean failed owned Job launch");
          if(!Drain(job,10000)||WaitForSingleObject(child.Process,10000)!=0)throw new InvalidOperationException("Failed owned Job launch drain unconfirmed");
          Record("launch_or_run_failure_cleaned",child.Pid,Active(job),exitKnown?childExit:(uint)failureExit,failureExit,true);
        } catch(Exception cleanupError) { Console.Error.WriteLine("Owned Job cleanup unconfirmed: "+cleanupError.Message); }
      }
      return failureExit;
    } finally {
      if(child.Thread!=IntPtr.Zero)CloseHandle(child.Thread);
      if(child.Process!=IntPtr.Zero)CloseHandle(child.Process);
      if(job!=IntPtr.Zero)CloseHandle(job);
      if(attributes!=IntPtr.Zero){if(attributesReady)DeleteProcThreadAttributeList(attributes);Marshal.FreeHGlobal(attributes);}
      if(jobList!=IntPtr.Zero)Marshal.FreeHGlobal(jobList);
    }
  }
}
'@
$code = [SahayOwnedJob]::Run([string]$request.executable,[string[]]$request.args,[string]$request.cwd,[int]$request.budgetMs,[bool]$request.failAssignment)
exit $code
