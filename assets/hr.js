(function () {
  "use strict";
  if (!window.DroneAuth || !DroneAuth.requireLogin()) return;

  function canRemind() {
    // A reminder is allowed for HR and executives without editing the assignment.
    return DroneAuth.can("hrview", "view") && (DroneAuth.isHr() || DroneAuth.isExecutive());
  }

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  }

  function parseStamp(s) {
    if (!s) return NaN;
    var t = Date.parse(String(s).replace(" ", "T"));
    return isNaN(t) ? NaN : t;
  }

  function weekAgo() {
    return Date.now() - 7 * 24 * 3600 * 1000;
  }

  function inWeek(row) {
    var t = parseStamp(row.CompletedAt) || parseStamp(row.UpdatedAt);
    return !isNaN(t) && t >= weekAgo();
  }

  function setStatus(msg, bad) {
    var el = document.getElementById("status");
    if (el) { el.textContent = msg || ""; el.classList.toggle("bad", !!bad); }
  }

  function render(works) {
    var reminders = canRemind();
    var assigned = works.length;
    var submitted = works.filter(function (r) { return r.Status === "Submitted" || r.CompletedAt; }).length;
    var approved = works.filter(function (r) { return r.ManagerDecision === "Approved" || r.Status === "Approved"; }).length;
    var pending = works.filter(function (r) { return r.Status === "Submitted" && (r.ManagerDecision === "Pending" || !r.ManagerDecision); }).length;
    document.getElementById("hrKpi").innerHTML = [
      ["Total assignments", assigned],
      ["Submitted / done", submitted],
      ["Manager approved", approved],
      ["Awaiting authorization", pending]
    ].map(function (row) {
      return '<div class="dash-card tile-glow"><div class="n">' + esc(row[1]) + '</div><div class="l">' + esc(row[0]) + "</div></div>";
    }).join("");

    var weekWorks = works.filter(inWeek);
    var byPerson = {};
    weekWorks.forEach(function (row) {
      var p = row.AssignedToName || "—";
      if (!byPerson[p]) byPerson[p] = { dept: row.Department || "—", assigned: 0, submitted: 0, approved: 0, pending: 0 };
      byPerson[p].assigned += 1;
      if (row.Status === "Submitted" || row.CompletedAt) byPerson[p].submitted += 1;
      if (row.ManagerDecision === "Approved") byPerson[p].approved += 1;
      if (row.Status === "Submitted" && row.ManagerDecision === "Pending") byPerson[p].pending += 1;
    });
    document.getElementById("weeklyBody").innerHTML = Object.keys(byPerson).map(function (p) {
      var r = byPerson[p];
      return "<tr><td>" + esc(p) + "</td><td>" + esc(r.dept) + "</td><td>" + r.assigned + "</td><td>" + r.submitted +
        "</td><td>" + r.approved + "</td><td>" + r.pending + "</td></tr>";
    }).join("") || '<tr><td colspan="6">No assignment activity in the last 7 days.</td></tr>';

    document.getElementById("allWorkBody").innerHTML = works.map(function (row) {
      var open = row.Status !== "Approved" && row.ManagerDecision !== "Approved";
      var ping = open && reminders ? '<button type="button" class="hr-ping" data-work="' + esc(row.WorkId) + '">Remind</button>' : "—";
      return "<tr><td>" + esc(row.WorkId) + "</td><td>" + esc(row.ProjectNo) + "</td><td>" + esc(row.TaskTitle) +
        "</td><td>" + esc(row.AssignedToName) + "</td><td>" + esc(row.Department) + "</td><td>" + esc(row.RequestingDepartment || "—") +
        "</td><td>" + esc(row.CrossDeptRequest || "No") + "</td><td>" + esc(row.Status) + "</td><td>" + esc(row.ManagerDecision || "Pending") +
        "</td><td>" + esc(row.UpdatedAt) + "</td><td>" + ping + "</td></tr>";
    }).join("") || '<tr><td colspan="11">No assignments yet.</td></tr>';

    var s = DroneAuth.user();
    var line = document.getElementById("userLine");
    if (line && s) line.textContent = s.displayName + " · " + s.role;
  }

  async function load() {
    DroneAuth.showLoading("Loading HR view…");
    try {
      var data = await DroneAuth.bootstrap("hrview");
      if (!data) return;
      render(data.workAssignments || []);
      setStatus("HR supervision loaded.");
      DroneAuth.decorateChrome();
    } catch (err) {
      setStatus(err.message || String(err), true);
    } finally {
      DroneAuth.hideLoading();
    }
  }

  document.getElementById("btnReload").addEventListener("click", load);
  document.getElementById("allWorkBody").addEventListener("click", async function (ev) {
    var btn = ev.target.closest(".hr-ping");
    if (!btn || !canRemind()) return;
    var workId = btn.getAttribute("data-work");
    btn.disabled = true;
    DroneAuth.showLoading("Sending reminder…");
    try {
      var data = await DroneAuth.cloudRequest("hrPingWork", { workId: workId }, 45000);
      DroneAuth.clearBootCache();
      setStatus(data.message || "Reminder sent.");
    } catch (err) {
      setStatus(err.message || String(err), true);
      btn.disabled = false;
    } finally {
      DroneAuth.hideLoading();
    }
  });
  document.getElementById("btnPrintWeek").addEventListener("click", function () { window.print(); });
  DroneAuth.decorateChrome();
  load();
}());