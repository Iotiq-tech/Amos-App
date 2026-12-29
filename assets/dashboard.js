(function () {
  "use strict";

  if (!DroneAuth.requireLogin()) return;

  var dashboard = document.querySelector(".dash");
  var loading = false;

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  }

  function setStatus(msg, bad) {
    var el = document.getElementById("status");
    el.textContent = msg || "";
    el.title = el.textContent;
    el.classList.toggle("bad", !!bad);
  }

  var PROCESS_STAGES = [
    "Enquiry",
    "Store requisition",
    "Outside test pass",
    "POC",
    "Pilot",
    "Full production",
    "Testing"
  ];

  function projectProgress_(row) {
    var pct = row.Progress;
    return Number.isFinite(pct) && pct >= 0 && pct <= 100 ? pct : null;
  }

  function progressTone_(pct) {
    if (pct >= 100) return "done";
    if (pct >= 70) return "high";
    if (pct >= 35) return "mid";
    return "low";
  }

  function progressCell_(row) {
    var pct = projectProgress_(row);
    if (pct == null) return "Not reported";
    var count = Number.isInteger(row.GateCount) ? row.GateCount + " approved" : "";
    var next = row.NextGate === "Complete" ? "Complete" : row.NextGate ? "Next: " + row.NextGate : "";
    return (
      '<div class="proj-progress">' +
        '<div class="proj-progress-meta"><span>' + pct + "%</span><span>" + count + "</span></div>" +
        '<div class="proj-progress-track" role="progressbar" aria-valuenow="' + pct + '" aria-valuemin="0" aria-valuemax="100" aria-label="Project completion">' +
          '<div class="proj-progress-fill ' + progressTone_(pct) + '" style="width:' + pct + '%"></div>' +
        "</div>" +
        (next ? "<small>" + esc(next) + "</small>" : "") +
      "</div>"
    );
  }

  function render(state) {
    var s = DroneAuth.user();
    document.getElementById("userLine").textContent = s.displayName + " · " + s.role;
    if (state.settings && state.settings.CompanyName) {
      document.getElementById("companyName").textContent = state.settings.CompanyName;
    }

    function allowed(form) { return DroneAuth.can(form, "view"); }
    var canWork = allowed("workassign") || allowed("workreport") || allowed("hrview");
    var canApprove = ["CEO", "COO", "CTO"].includes(s.role) && allowed("executive");
    var legend = document.getElementById("gateLegend");
    if (legend) legend.hidden = !canApprove;
    var enquiries = allowed("enquiry") ? state.enquiries || [] : [];
    if (!DroneAuth.isExecutive() && !DroneAuth.isHr() && !DroneAuth.isStore() && !DroneAuth.isCoordinator() && !DroneAuth.isDeptManager()) {
      enquiries = enquiries.filter(function (row) {
        return DroneAuth.ownsProject(row.OwnerUserId, row.OwnerEmail, row.Coordinator) ||
          (s.displayName && row.AssignedTo === s.displayName);
      });
    }
    var reqs = allowed("requisition") ? state.requisitions || [] : [];
    var passes = allowed("pass") ? state.passes || state.gatePasses || [] : [];
    var prints = allowed("print3d") ? state.printJobs || [] : [];
    var pos = allowed("purchase") ? state.purchaseOrders || [] : [];
    var works = canWork ? state.workAssignments || [] : [];
    var notes = state.notifications || [];

    var open = enquiries.filter(function (r) { return ["Closed", "Rejected"].indexOf(r.Status) < 0; }).length;
    var workPending = works.filter(function (r) { return r.Status === "Submitted"; }).length;
    var workDone = works.filter(function (r) { return r.ManagerDecision === "Approved" || r.Status === "Approved"; }).length;
    var pendingReq = reqs.filter(function (r) { return r.CoordinatorDecision === "Pending" || r.Status === "Submitted" || r.Status === "Draft"; }).length;
    var pendingPass = passes.filter(function (r) { return r.StoreDecision === "Pending" || r.CoordinatorDecision === "Pending"; }).length;
    var pendingPrint = prints.filter(function (r) { return r.ApprovalDecision === "Pending" || r.Status === "Pending approval"; }).length;
    var pendingPo = pos.filter(function (r) { return r.AuthorizeDecision === "Pending" || r.Status === "Draft" || r.Status === "Submitted"; }).length;
    var tiles = [];
    if (allowed("enquiry")) {
      var scores = enquiries.map(projectProgress_).filter(Number.isFinite);
      var average = scores.length ? Number((scores.reduce(function (a, b) { return a + b; }, 0) / scores.length).toFixed(2)) + "%" : "—";
      tiles.push(["Projects open", open], ["Avg completion", average]);
    }
    if (allowed("requisition")) tiles.push(["Store requisitions waiting", pendingReq]);
    if (allowed("pass")) tiles.push(["Test passes waiting", pendingPass]);
    if (allowed("print3d")) tiles.push(["3D prints waiting", pendingPrint]);
    if (allowed("purchase")) tiles.push(["POs waiting", pendingPo]);
    if (canWork) {
      tiles.push(["Work awaiting auth", workPending]);
      tiles.push(["Work approved", workDone]);
    }
    tiles.push(["Notifications", notes.length]);
    document.getElementById("kpi").innerHTML = tiles.map(function (row) {
      return '<div class="dash-card tile-glow"><div class="n">' + esc(row[1]) + '</div><div class="l">' + esc(row[0]) + "</div></div>";
    }).join("");

    renderDept_(works);
    renderProcess_(works, enquiries);
    renderPeople_(works);

    document.getElementById("pendingPanel").hidden = !canWork && !["requisition", "pass", "print3d", "purchase"].some(allowed);
    document.querySelectorAll(".dash-view-btn").forEach(function (btn) {
      btn.hidden = btn.dataset.view === "projects" ? !allowed("enquiry") : !canWork;
    });
    var active = document.querySelector(".dash-view-btn.on:not([hidden])") || document.querySelector(".dash-view-btn:not([hidden])");
    document.querySelector(".dash-views").hidden = !active;
    selectView(active);

    function pageLink_(file, label, form, enq) {
      if (!DroneAuth.can(form, "view")) return "";
      var href = file + (enq ? ("?enq=" + encodeURIComponent(enq)) : "");
      return '<a href="' + href + '">' + label + "</a>";
    }
    document.getElementById("projectBody").innerHTML = enquiries.map(function (row) {
      var links = [
        canApprove && row.ProjectNo ? '<a href="12_Executive.html?project=' + encodeURIComponent(row.ProjectNo) + '">Approvals</a>' : "",
        pageLink_("01_Enquiry_Sheet.html", "Enquiry", "enquiry", row.EnquiryNo),
        pageLink_("02_Store_Requisition.html", "Store", "requisition", row.EnquiryNo),
        pageLink_("03_Outside_Test_Pass.html", "Pass", "pass", row.EnquiryNo),
        pageLink_("06_Purchase_Order.html", "PO", "purchase", row.EnquiryNo),
        pageLink_("07_Work_Assign.html", "Work", "workassign", row.EnquiryNo),
        pageLink_("09_Project_Pack.html", "Pack", "projectpack", ""),
        pageLink_("10_HR_Supervision.html", "HR", "hrview", "")
      ].filter(Boolean).join(" · ");
      return "<tr><td>" + esc(row.ProjectNo) + "</td><td>" + esc(row.EnquiryNo) + "</td><td>" + esc(row.ProjectTitle) +
        "</td><td>" + esc(row.AssignedTo || row.Coordinator || row.OwnerUserId) + "</td><td>" + esc(row.CurrentStage) +
        "</td><td class=\"progress-cell\">" + progressCell_(row) + "</td><td>" + esc(row.Status) +
        "</td><td>" + (links || "—") + "</td></tr>";
    }).join("") || '<tr><td colspan="8">No projects for your role yet.</td></tr>';

    var pending = [];
    reqs.forEach(function (row) {
      if (row.CoordinatorDecision === "Pending" || row.Status === "Submitted") {
        pending.push(["Store requisition", row.RequisitionID, row.ProjectNo, "Project coordinator", row.Status]);
      }
    });
    passes.forEach(function (row) {
      if (row.StoreDecision === "Pending") pending.push(["Outside test pass", row.PassID, row.ProjectNo, "Store manager", row.Status]);
      else if (row.CoordinatorDecision === "Pending") pending.push(["Outside test pass", row.PassID, row.ProjectNo, "Project coordinator", row.Status]);
    });
    prints.forEach(function (row) {
      if (row.ApprovalDecision === "Pending" || row.Status === "Pending approval") {
        pending.push(["3D print", row.PrintId, row.ProjectNo, "Project coordinator", row.Status]);
      }
    });
    pos.forEach(function (row) {
      if (row.AuthorizeDecision === "Pending" || row.Status === "Draft" || row.Status === "Submitted") {
        pending.push(["Purchase order", row.PoNo, row.ProjectNo, "Authorizer", row.Status]);
      }
    });
    works.forEach(function (row) {
      if (row.Status === "Submitted") {
        pending.push(["Work authorization", row.WorkId, row.ProjectNo, row.AssignedByName || "Reporting manager", row.Status]);
      }
    });
    document.getElementById("pendingBody").innerHTML = pending.map(function (row) {
      return "<tr><td>" + esc(row[0]) + "</td><td>" + esc(row[1]) + "</td><td>" + esc(row[2]) + "</td><td>" + esc(row[3]) + "</td><td>" + esc(row[4]) + "</td></tr>";
    }).join("") || '<tr><td colspan="5">Nothing waiting.</td></tr>';

    var recent = notes.slice().reverse().slice(0, 20);
    document.getElementById("notifyBody").innerHTML = recent.map(function (row) {
      return "<tr><td>" + esc(row.CreatedAt) + "</td><td>" + esc(row.Event) + "</td><td>" + esc(row.ToName) + "</td><td>" + esc(row.Subject) + "</td><td>" + esc(row.MailStatus) + "</td></tr>";
    }).join("") || '<tr><td colspan="5">No notifications yet. They appear when forms are saved to the cloud.</td></tr>';
  }

  function bump_(map, key, field) {
    if (!map[key]) map[key] = { assigned: 0, submitted: 0, approved: 0, rejected: 0, pending: 0, projects: {} };
    map[key][field] += 1;
  }

  function renderDept_(works) {
    var body = document.getElementById("deptBody");
    if (!body) return;
    var map = {};
    (works || []).forEach(function (row) {
      var d = row.Department || "General";
      bump_(map, d, "assigned");
      if (row.Status === "Submitted") bump_(map, d, "submitted");
      if (row.ManagerDecision === "Approved" || row.Status === "Approved") bump_(map, d, "approved");
      if (row.ManagerDecision === "Rejected" || row.Status === "Rejected") bump_(map, d, "rejected");
    });
    body.innerHTML = Object.keys(map).map(function (d) {
      var row = map[d];
      var pct = row.assigned ? Math.round((row.approved / row.assigned) * 100) : 0;
      return "<tr><td>" + esc(d) + "</td><td>" + row.assigned + "</td><td>" + row.submitted +
        "</td><td>" + row.approved + "</td><td>" + row.rejected + "</td><td>" + pct + "%</td></tr>";
    }).join("") || '<tr><td colspan="6">No work assignments yet. Managers use Assign work.</td></tr>';
  }

  function renderProcess_(works, enquiries) {
    var body = document.getElementById("processBody");
    if (!body) return;
    var stages = PROCESS_STAGES.slice();
    var map = {};
    stages.forEach(function (s) { map[s] = { assigned: 0, submitted: 0, approved: 0, projects: {} }; });
    (works || []).forEach(function (row) {
      var s = row.ProcessStage || "Enquiry";
      if (!map[s]) map[s] = { assigned: 0, submitted: 0, approved: 0, projects: {} };
      map[s].assigned += 1;
      if (row.Status === "Submitted" || row.CompletedAt) map[s].submitted += 1;
      if (row.ManagerDecision === "Approved" || row.Status === "Approved") map[s].approved += 1;
      if (row.ProjectNo) map[s].projects[row.ProjectNo] = true;
    });
    (enquiries || []).forEach(function (row) {
      var s = row.CurrentStage || "Enquiry";
      if (!map[s]) map[s] = { assigned: 0, submitted: 0, approved: 0, projects: {} };
      if (row.ProjectNo) map[s].projects[row.ProjectNo] = true;
    });
    body.innerHTML = Object.keys(map).map(function (s) {
      var row = map[s];
      return "<tr><td>" + esc(s) + "</td><td>" + row.assigned + "</td><td>" + row.submitted +
        "</td><td>" + row.approved + "</td><td>" + Object.keys(row.projects).length + "</td></tr>";
    }).join("");
  }

  function renderPeople_(works) {
    var body = document.getElementById("peopleBody");
    if (!body) return;
    var map = {};
    (works || []).forEach(function (row) {
      var p = row.AssignedToName || "Unassigned";
      bump_(map, p, "assigned");
      if (row.Status === "Submitted" || row.CompletedAt) bump_(map, p, "submitted");
      if (row.ManagerDecision === "Approved" || row.Status === "Approved") bump_(map, p, "approved");
      if (row.Status === "Submitted" && (row.ManagerDecision === "Pending" || !row.ManagerDecision)) bump_(map, p, "pending");
    });
    body.innerHTML = Object.keys(map).map(function (p) {
      var row = map[p];
      return "<tr><td>" + esc(p) + "</td><td>" + row.assigned + "</td><td>" + row.submitted +
        "</td><td>" + row.approved + "</td><td>" + row.pending + "</td></tr>";
    }).join("") || '<tr><td colspan="5">No person assignments yet.</td></tr>';
  }

  function selectView(active) {
    document.querySelectorAll(".dash-view-btn").forEach(function (btn) {
      btn.classList.toggle("on", btn === active);
      btn.setAttribute("aria-pressed", String(btn === active));
    });
    document.querySelectorAll(".dash-panel").forEach(function (panel) {
      panel.hidden = !active || panel.dataset.panel !== active.dataset.view;
    });
  }

  async function load() {
    if (loading || !DroneAuth.requireLogin()) return;
    loading = true;
    dashboard.hidden = true;
    DroneAuth.showLoading("Loading dashboard…");
    try {
      var data = await DroneAuth.bootstrap("dashboard");
      if (!data) {
        dashboard.hidden = false;
        setStatus("Dashboard could not be loaded. Sign in again or reload.", true);
        return;
      }
      render(data);
      DroneAuth.decorateChrome();
      dashboard.hidden = false;
      setStatus("Dashboard loaded.");
    } catch (err) {
      dashboard.hidden = false;
      setStatus(err.message || String(err), true);
      if (/sign in again/i.test(String(err.message || ""))) {
        DroneAuth.clearSession();
        location.href = DroneAuth.loginHref();
      }
    } finally {
      loading = false;
      DroneAuth.hideLoading();
    }
  }

  document.getElementById("btnCloud").addEventListener("click", load);
  document.getElementById("btnReload").addEventListener("click", load);
  document.querySelectorAll(".dash-view-btn").forEach(function (btn) {
    btn.addEventListener("click", function () { if (!btn.hidden) selectView(btn); });
  });
  DroneAuth.decorateChrome();
  load();
}());
