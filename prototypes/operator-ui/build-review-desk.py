"""Derive the light concept from the shared throwaway interactions."""
from pathlib import Path

directory = Path(__file__).resolve().parent
page = (directory / "night-console.html").read_text(encoding="utf-8")
page = page.replace('content="dark"', 'content="light"')
page = page.replace("SAHAY — Night console prototype", "SAHAY — Review desk prototype")
page = page.replace("SAHAY / CONCEPT 02", "SAHAY / CONCEPT 01")
page = page.replace('class="active" href="night-console.html" aria-current="page"', 'href="night-console.html"')
page = page.replace('href="review-desk.html">01 / Review desk', 'class="active" href="review-desk.html" aria-current="page">01 / Review desk')
page = page.replace("Make the next review count.", "Action queue")
page = page.replace("North 24 Parganas · Triage queue · All reports are synthetic", "North 24 Parganas · Review urgency. Check the evidence. Decide the next step.")
page = page.replace("Report inspector", "Review workspace")
page = page.replace("Read the evidence. Keep uncertainty visible.", "Priority first. Every report keeps its source.")
page = page.replace("Live replay", "Simulate night")
page = page.replace("A console to think with.", "A calmer place to review.")
page = page.replace("Back to console", "Back to review desk")
page = page.replace('<div class="mission-actions">', '<div class="mission-actions"><button class="button primary" id="intake-button" type="button">＋ Add report</button>')

css = r"""
    :root{--bg:#f3f6f6;--surface:#fff;--raised:#f1f6f5;--hover:#e7efed;--line:#dce4e2;--text:#172f30;--muted:#506768;--quiet:#607575;--amber:#805817;--amber-bg:#fff6e5;--red:#a83a38;--red-bg:#fff0ed;--green:#27644e;--green-bg:#edf6ef;--font:"Segoe UI",Arial,sans-serif}
    [hidden]{display:none!important}body{font-size:14px;letter-spacing:0}.shell{grid-template-columns:76px minmax(0,1fr)}
    .rail{background:#123b3b;border-color:#123b3b;padding-top:25px}.logo{background:#eff6f0;color:#123b3b;border-radius:9px}
    .rail-link{color:#a4bfba}.rail-link:hover,.rail-link.current{background:#28504f;color:#fff;border-color:#426762;border-radius:9px}
    .rail-bottom{color:#a4bfba}.topbar{background:#fff;padding:18px 34px;min-height:82px}.brand-word{font-size:21px;letter-spacing:.12em}
    .prototype-tag{color:#496b5d;border-color:#d1e1d8;background:#f2f7f2;border-radius:20px;padding:4px 9px}
    .top-sub{font-size:9px;letter-spacing:.1em}.concepts{font-size:12px;gap:22px}.concepts .active{color:#176459;border-color:#176459}
    .main{padding:28px 34px 22px;max-width:1640px;margin:0 auto}.mission{margin-bottom:23px}.mission h1{font-size:33px;font-weight:650;letter-spacing:-.04em;margin-top:7px}
    .mission p{font-size:13px}.eyebrow{font-size:10px;letter-spacing:.1em}.connection{font-size:9px;letter-spacing:.05em}
    .button{border-radius:7px;border-color:#cddbd7;background:#fff;font-size:12px;min-height:39px;padding:9px 13px;color:var(--text)}
    .button:hover{background:#f0f5f3;border-color:#92b2a8}.button.primary{background:#146453;border-color:#146453;color:white}.button.primary:hover{background:#0c5143;border-color:#0c5143}
    .button.subtle{background:transparent}.button.danger{color:#a43c36;border-color:#e2beb9}.button.danger:hover{background:#fff0ed}
    button:focus-visible,a:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible{outline-color:#146453}
    .totals{background:transparent;border:0;gap:14px;border-radius:0;margin-bottom:23px}
    .total{border:1px solid var(--line)!important;border-radius:10px;min-height:86px;padding:17px 20px;background:#fff;box-shadow:0 2px 3px #183e3503}
    .total:hover,.total[aria-pressed="true"]{background:#f8fbf9}.total[aria-pressed="true"]:after{left:10px;right:10px;background:#1e6b59;height:2px}
    .total-name{font-size:12px}.total-number{font:600 29px/1 var(--font);letter-spacing:-.05em}.total small{font-size:11px}.priority-dot.medium{background:#628772}.priority-dot.low{background:#64849a}
    .console-grid{grid-template-columns:minmax(350px,.94fr) minmax(410px,1.06fr);gap:22px;align-items:start}
    .queue,.inspector{border-radius:12px;overflow:hidden;box-shadow:0 4px 15px #1b4d3b03}.inspector-sticky{top:18px}
    .section-heading,.inspector .section-heading{padding:18px 20px;background:white}.section-heading h2{font-size:15px;font-weight:650}
    .count-tag{border:0;background:#ecf3f0;color:#2d6b56;font-size:10px;padding:3px 7px;border-radius:5px}.queue-subtitle{font-size:11px;margin-top:4px}.inspector-kicker{color:#27725c}
    .queue-toolbar{padding:13px 16px;gap:8px;background:#fff}.search{background:#f8faf9;border-color:#dce5e1;border-radius:7px}.search input{padding:9px 0}
    .filter{background:white;border-color:#dce5e1;border-radius:7px;height:36px}.rejected-toggle{font-size:10px}.rejected-toggle input{accent-color:#146453}
    .arrivals{border-radius:7px;background:#f1f7f3;color:#246147;border-color:#b9d8c8;margin-bottom:0}.arrivals span{color:#477b62}
    .table-wrap{overflow:auto;max-height:695px;scrollbar-width:thin;scrollbar-color:#bfd0c8 transparent;background:#fbfcfb}
    table{display:block;width:100%;min-width:0}thead{display:none}tbody{display:grid;gap:11px;padding:15px}tbody tr{display:grid;grid-template-columns:1fr auto;gap:8px 10px;border:1px solid #dce5e0;background:white;border-radius:9px;padding:15px 16px;transition:background .12s}
    tbody tr:hover{background:#f6faf7;border-color:#b7cdc0}tbody tr.selected{background:#eff7f3;border-color:#5e9d83;box-shadow:inset 3px 0 #297653}
    td,th,th:first-child,td:first-child,th:last-child,td:last-child{border:0;padding:0}
    td:nth-child(1){grid-column:1;grid-row:1}td:nth-child(2){grid-column:1/-1;grid-row:2}td:nth-child(3){grid-column:1/-1;grid-row:3}td:nth-child(4){grid-column:2;grid-row:1;text-align:right}
    .report-button{font:9px var(--mono);color:#586e65}.report-title{font-size:15px;max-width:none;line-height:1.4;margin-top:4px;font-weight:600;letter-spacing:-.01em}
    .report-meta{margin-top:5px;font-size:10px}.signal{max-width:none;font-size:12px;color:#4e6c5f}.signal small{display:inline;font-size:10px;margin-left:12px;color:#60796d}.review-state{font-size:10px}.location-state{font-size:9px;margin-top:4px}
    .badge{border-radius:5px;font-size:10px;padding:4px 7px;border-color:#c5d7d0;color:#3d6a5a;background:#f2f7f4}
    .badge.critical{color:#a33232;background:#fff0ed;border-color:#f0cdc8}.badge.high{color:#815314;background:#fff6e4;border-color:#ecd6ad}
    .badge.medium{color:#426c52;background:#f0f6ed;border-color:#cddfc5}.badge.low{color:#426c82;background:#eff5f9;border-color:#c9dce7}.badge.unassessed{color:#4d6587;background:#edf2fa;border-color:#cdd9ed}
    .queue-bottom{font-size:9px;background:#fff}.queue-bottom span:last-child{display:none}.queue-note{font-size:10px;color:#5e766a}
    .inspector-body{padding:21px 23px;display:block}.inspector h3{font-size:25px;line-height:1.25;font-weight:600;margin-bottom:10px;letter-spacing:-.035em}
    .inspector-summary{font-size:12px;line-height:1.65;margin-bottom:12px}.report-id{font-size:10px}.metadata{margin:12px 0 15px}
    .status-strip{color:#79571b;background:#fff7e8;border-color:#ecdfc1;border-radius:7px;padding:10px 12px;margin-bottom:20px;font-size:11px}
    .source-first{margin:18px 0 0}.source-first h4{color:#2b6a54;margin-bottom:10px}.inspector h4{font-size:10px;letter-spacing:.08em}
    blockquote{background:#f3f7f4;border-color:#4d9777;color:#254b3b;padding:15px 17px;border-radius:0 7px 7px 0;font-size:14px;line-height:1.8}
    .source-meta{font-size:9px;color:#60796b;margin:8px 0 19px}.facts{border-color:#e2e9e4;padding:17px 0;gap:17px 22px;margin-bottom:20px}.facts dt{font-size:9px}.facts dd{font-size:13px}.unverified{color:#725414!important}
    .reason-list{font-size:12px;color:#4a6658;line-height:1.65;margin-bottom:19px}.reason-list li::marker{color:#40755b}.review-note{font-size:10px;line-height:1.65;margin:14px 0}
    .suggestion-box{background:#f7f9f7;border:1px solid #dde7df;border-radius:8px;padding:13px 14px;margin:18px 0}.suggestion-box h4{font-size:9px;color:#54765d;margin-bottom:6px}.suggestion-box strong{font-size:12px;font-weight:600}.suggestion-box p{font-size:10px;color:#5b7463;margin:5px 0 0}
    .inspector{display:flex;flex-direction:column;max-height:calc(100vh - 335px);min-height:360px}.inspector>.section-heading{flex:none}.inspector-body{overflow:auto;flex:1;min-height:0;scrollbar-width:thin;scrollbar-color:#bfd0c8 transparent}
    .inspector-actions{display:flex;gap:8px;padding:14px 20px;border-top:1px solid #e2e9e4;flex-wrap:wrap;flex:none;background:#fff}.inspector-actions .primary{flex:1;min-height:43px}.inspector-actions .button{font-size:12px}.inspector-actions .danger{margin-left:auto}
    .footer{background:#f3f6f6;padding:15px 34px;color:#607368;font-size:9px;border-color:#dce4de}.footer a{color:#317054}
    dialog{background:white;border-color:#bfcec4;border-radius:12px;box-shadow:0 24px 90px #123b3b26}dialog::backdrop{background:#132e3860}
    .dialog-head,.dialog-actions{border-color:#e1e8e2}.field input,.field select,.field textarea{background:#fbfcfb;color:#183e2e;border-color:#c9d8cd;border-radius:6px}
    .feedback{background:#183f32;color:white;border-color:#47765a;border-radius:8px;box-shadow:0 6px 26px #143d2c22}.feedback button{color:#cfe8b2}.rejection-detail{background:#fff2ef;border-color:#efcdc5;color:#93382c}.rejection-detail p{color:#755145}
    .intake-info{background:#f2f6f3;padding:12px;border-radius:6px;margin-top:12px!important;font-size:11px!important}
    @media(min-width:1600px){.console-grid{grid-template-columns:minmax(380px,.9fr) minmax(480px,1.1fr)}.main{padding:32px 45px}.report-title{max-width:none}.signal{max-width:none}.inspector-body{padding:25px 28px}}
    @media(max-width:1100px){.console-grid{grid-template-columns:minmax(310px,.95fr) minmax(350px,1.05fr);gap:16px}.main{padding:24px}.topbar{padding:17px 24px}.inspector-body{padding:18px}.inspector-overview,.inspector-evidence{grid-column:auto;grid-row:auto}.total{padding:14px;min-height:80px}.total small{font-size:10px}.queue-toolbar .search{flex-basis:100%}.mission-actions{gap:6px}.mission-actions .button{padding:9px}.mission h1{font-size:30px}.mission p{max-width:340px}}
    @media(max-width:850px){.console-grid{grid-template-columns:1fr}.inspector-sticky{position:static}.inspector{max-height:none;min-height:0}.inspector-body{overflow:visible}.table-wrap{max-height:495px}.totals{gap:9px}.mission{align-items:flex-start}.mission-actions{flex-wrap:wrap;justify-content:flex-end}.mission-actions .subtle{display:none}.mission p{max-width:260px}.concepts{gap:12px}.inspector-body{padding:22px}.main{padding:22px}.topbar{padding:17px 22px}}
    @media(max-width:600px){.shell{grid-template-columns:1fr}.rail{display:none}.topbar{padding:15px 18px}.top-sub{display:none}.brand{display:block}.brand-word{font-size:18px}.prototype-tag{font-size:8px;margin-top:5px}.concepts{font-size:10px;gap:9px;max-width:175px}.main{padding:22px 16px}.mission{display:block}.mission h1{font-size:31px}.mission p{max-width:none;font-size:12px}.mission-actions{justify-content:flex-start;margin-top:16px}.connection{justify-content:flex-start}.totals{grid-template-columns:repeat(2,1fr);gap:9px}.total{min-height:78px;padding:14px 15px}.total small{font-size:10px}.total-number{font-size:27px}tbody{padding:12px;gap:10px}tbody tr{padding:14px}.report-title{font-size:14px}.review-state{font-size:9px}.section-heading{padding:16px}.inspector-body{padding:19px}.inspector h3{font-size:24px}.footer{padding:14px 16px;font-size:9px}.feedback{left:50%;max-width:calc(100% - 30px)}.inspector-actions{position:static}.signal small{margin-left:7px}}
"""
page = page.replace("</style>", css + "\n  </style>", 1)

intake = """
  <dialog id="intake-dialog" aria-labelledby="intake-title"><form id="intake-form">
    <div class="dialog-head"><h2 id="intake-title">Add a synthetic report</h2><button class="close-dialog" type="button" data-close="intake-dialog" aria-label="Close intake">×</button></div>
    <div class="dialog-body"><p>Preview how a report enters the review queue. Use fictional information only.</p><label class="field">Message<textarea id="intake-message" maxlength="2000" required placeholder="Paste a fictional Hindi, Bengali or English message…"></textarea></label><p class="intake-info">Interface preview · This adds an unassessed report. AI analysis is not connected.</p></div>
    <div class="dialog-actions"><button class="button subtle" type="button" data-close="intake-dialog">Cancel</button><button class="button primary" type="submit">Add to queue</button></div>
  </form></dialog>
"""
page = page.replace('<div class="feedback" id="feedback"', intake + '\n  <div class="feedback" id="feedback"', 1)

extra = r"""
  <script>
    const deskActions = document.querySelector('.inspector-actions');
    document.querySelector('.inspector').append(deskActions);
    const deskOverview = document.querySelector('.inspector-overview');
    const deskEvidence = document.querySelector('.inspector-evidence');
    const deskSource = document.createElement('section');
    deskSource.className = 'source-first';
    const deskSourceHeading = deskEvidence.querySelectorAll('h4')[1];
    deskSourceHeading.textContent = 'Original citizen message';
    deskSource.append(deskSourceHeading, $('detail-evidence'), $('source-meta'));
    deskOverview.insertBefore(deskSource, $('detail-facts'));
    const deskSuggestion = document.createElement('section');
    deskSuggestion.className = 'suggestion-box';
    const deskSuggestionLabel = document.createElement('h4');
    deskSuggestionLabel.textContent = 'Suggested next step';
    const deskSuggestionTitle = document.createElement('strong');
    const deskSuggestionNote = document.createElement('p');
    deskSuggestionNote.textContent = 'Suggestion only · Team availability unknown · No dispatch';
    deskSuggestion.append(deskSuggestionLabel, deskSuggestionTitle, deskSuggestionNote);
    deskEvidence.insertBefore(deskSuggestion, deskEvidence.querySelector('.review-note'));
    function updateDeskSuggestion(){
      const report = current();
      const need = report.need.toLowerCase();
      deskSuggestionTitle.textContent = report.priority === 'unassessed' ? 'Review and assess the original message' :
        need.includes('boat') ? 'Consider a water-rescue team after verification' :
        need.includes('medical') ? 'Consider a medical assessment team' :
        need.includes('electrical') ? 'Request a qualified electrical hazard assessment' :
        need.includes('water') || need.includes('food') ? 'Consider shelter supply support' :
        'Clarify the location and information requested';
    }
    document.addEventListener('click', () => setTimeout(updateDeskSuggestion, 0));
    document.addEventListener('submit', () => setTimeout(updateDeskSuggestion, 0));
    $('intake-button').addEventListener('click', () => {
      $('intake-message').value = '';
      openDialog('intake-dialog', 'intake-message');
    });
    $('intake-form').addEventListener('submit', event => {
      event.preventDefault();
      const text = $('intake-message').value.trim();
      if (!text) return;
      const id = 'RPT' + (1100 + reports.length);
      reports.push({
        id, priority:'unassessed', title:'New report · Awaiting assessment',
        location:'Unknown', need:'Unknown', people:'Unknown', injuries:'Unknown',
        hazard:'Unknown', language:'Not assessed', received:'Just now',
        reviewed:false, locationVerified:false,
        summary:'This report is awaiting assessment. No facts have been extracted.',
        signals:'Awaiting assessment', evidence:text,
        reasons:['AI analysis is not connected in this interface preview. Review the original message manually.']
      });
      selectedId = id;
      priority = 'all';
      $('search').value = '';
      renderQueue(); renderInspector(); updateDeskSuggestion();
      $('intake-dialog').close();
      $('detail-title').focus({preventScroll:true});
      notify(id + ' · Added for manual assessment. Unknowns preserved.');
    });
    updateDeskSuggestion();
  </script>
"""
page = page.replace("</body>", extra + "\n</body>")
(directory / "review-desk.html").write_text(page, encoding="utf-8")
print("Created review-desk.html")
