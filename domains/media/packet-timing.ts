export const packetTimingArgs = ['-show_entries', 'packet=stream_index,pts_time,duration_time', '-of', 'json'];

// Live WebM may omit the container duration. Use the span of the stored packets.
export function measurePacketTiming(output: string, videoStream?: number) {
  const {packets} = JSON.parse(output) as {
    packets?: Array<{stream_index?: number; pts_time?: string; duration_time?: string}>;
  };
  const unavailable = {duration: 0, frameRate: 0};
  if (!Array.isArray(packets) || !packets.length) return unavailable;

  let first = Infinity;
  let last = -Infinity;
  let firstFrame = Infinity;
  let lastFrame = -Infinity;
  let frames = 0;
  for (const packet of packets) {
    const start = Number(packet.pts_time);
    const length = packet.duration_time === undefined ? 0 : Number(packet.duration_time);
    if (!Number.isFinite(start) || !Number.isFinite(length) || length < 0) return unavailable;
    first = Math.min(first, start);
    last = Math.max(last, start + length);
    if (videoStream !== undefined && packet.stream_index === videoStream) {
      firstFrame = Math.min(firstFrame, start);
      lastFrame = Math.max(lastFrame, start);
      frames++;
    }
  }
  const duration = last - first;
  const frameSpan = lastFrame - firstFrame;
  return {
    duration: Number.isFinite(duration) && duration > 0 ? duration : 0,
    frameRate: Number.isFinite(frameSpan) && frameSpan > 0 ? (frames - 1) / frameSpan : 0,
  };
}
