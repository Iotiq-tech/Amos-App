/* Work assign / my work / project pack pages */
(function () {
  "use strict";

  if (!window.DroneAuth || !DroneAuth.requireLogin()) return;

  var KIND = document.body.dataset.doc;
  var state = { daily: {} };
  var current = null;
  var ready = false;
  var busy = false;

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  }
  function norm(v) { return String(v == null ? "" : v).trim(); }
  function val(id) {
    var el = document.getElementById(id);
    return el ? norm(el.value) : "";
  }
  function setVal(id, value) {
    var el = document.getElementById(id);
    if (el) el.value = value == null ? "" : String(value);
  }
  function warn(id, message) {
    var el = document.getElementById(id);
    if (!el) return;
    el.textContent = message || "";
    el.hidden = !message;
  }
  function setStatus(msg, bad) {
    var el = document.getElementById("status");
    if (!el) return;
    el.textContent = msg || "";
    el.title = msg || "";
    el.classList.toggle("bad", !!bad);
    warn("banner", bad ? msg : "");
  }
  function today() {
    var d = new Date();
    var p = function (n) { return String(n).padStart(2, "0"); };
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
  }

  function listValues(name, fallback) {
    var values = state.lists && state.lists[name];
    return values && values.length ? values : (fallback || []);
  }

  function fillSelect(id, options, keep) {
    var el = document.getElementById(id);
    if (!el || el.tagName !== "SELECT") return;
    var want = keep != null ? String(keep) : el.value;
    el.innerHTML = (options || []).map(function (opt) {
      var value = typeof opt === "string" ? opt : opt.value;
      var label = typeof opt === "string" ? opt : opt.label;
      return '<option value="' + esc(value) + '"' + (String(value) === String(want) ? " selected" : "") + ">" + esc(label) + "</option>";
    }).join("");
  }

  function applyLogo() {
    var img = document.getElementById("companyLogo");
    if (!img) return;
    var list = ["assets/company-logo.jpg", "assets/Amos.jpg", "assets/company-logo.svg"];
    if (state.settings && state.settings.LogoFile) list.unshift(state.settings.LogoFile);
    (function next(i) {
      if (i >= list.length) return;
      var probe = new Image();
      probe.onload = function () { img.src = list[i]; };
      probe.onerror = function () { next(i + 1); };
      probe.src = list[i];
    }(0));
  }

  function paintChrome() {
    if (state.settings) {
      var name = document.getElementById("companyName");
      if (name) name.textContent = state.settings.CompanyName || "AMOS";
      var contact = document.getElementById("companyContact");
      if (contact) {
        contact.textContent = [state.settings.Address, state.settings.Phone, state.settings.Email]
          .map(norm).filter(Boolean).join(" · ");
      }
    }
    var tag = document.getElementById("draftTag");
    if (tag) tag.textContent = val("Status") || "";
    var userLine = document.getElementById("userLine");
    var s = DroneAuth.user();
    if (userLine && s) userLine.textContent = s.displayName + " · " + s.role;
  }

  function applyEnquiry(enquiryNo) {
    var enq = state.enquiries.find(function (row) { return norm(row.EnquiryNo) === enquiryNo; });
    setVal("ProjectNo", enq ? enq.ProjectNo : "");
    setVal("ProjectTitle", enq ? enq.ProjectTitle : "");
  }

  function projectLabel(row) {
    return [row.EnquiryNo, row.ProjectNo, row.ProjectTitle].map(norm).filter(Boolean).join(" — ");
  }

  function fillCommon() {
    var enqOpts = [{ value: "", label: "Select project / enquiry" }].concat(state.enquiries.map(function (row) {
      return { value: norm(row.EnquiryNo), label: projectLabel(row) };
    }));
    fillSelect("EnquiryNo", enqOpts);
    fillSelect("DeclareEnquiryNo", enqOpts);
    if (KIND !== "workassign") return;
    var allDepts = listValues("Department").map(norm).filter(Boolean);
    var owning = assignableDepartments();
    fillSelect("OwningDepartment", [{ value: "", label: "Select department" }].concat(owning.map(function (dept) {
      return { value: dept, label: dept };
    })));
    fillSelect("RequestingDepartment", [{ value: "", label: "Select department" }].concat((allDepts.length ? allDepts : owning).map(function (dept) {
      return { value: dept, label: dept };
    })));
    fillSelect("ProcessStage", listValues("ProcessStage", ["Enquiry", "Store requisition", "Outside test pass", "POC", "Pilot", "Full production", "Testing"]));
    fillSelect("ManagerDecision", [
      { value: "Pending", label: "Pending" },
      { value: "Approved", label: "Approved (complete)" },
      { value: "Rejected", label: "Rejected (not complete)" }
    ], val("ManagerDecision") || "Pending");
  }

  function assignableDepartments() {
    var seen = [];
    (state.users || []).forEach(function (row) {
      var dept = norm(row.Department);
      if (dept && row.CanAssign === true && norm(row.UserId) && norm(row.Active).toLowerCase() === "yes" && seen.indexOf(dept) < 0) {
        seen.push(dept);
      }
    });
    return seen;
  }

  function departmentUsers() {
    var owner = val("OwningDepartment");
    return (state.users || []).filter(function (row) {
      return owner && norm(row.Department) === owner && row.CanAssign === true &&
        norm(row.UserId) && norm(row.Active).toLowerCase() === "yes";
    });
  }

  function fillAssignees(keepId) {
    var owner = val("OwningDepartment");
    var users = departmentUsers();
    fillSelect("AssignedToUserId", [{ value: "", label: "Select user" }].concat(users.map(function (row) {
      return { value: norm(row.UserId), label: [row.DisplayName, row.Role, row.UserId].filter(Boolean).join(" · ") };
    })), norm(keepId));
    warn("assigneeWarning", !owner ? "Select the owning department to see eligible users." :
      !users.length ? "No eligible staff here. Ask the owning manager to assign this work or check ReportsTo with HR." :
      keepId && !val("AssignedToUserId") ? "The previous assignee is unavailable in this department. Select an active user." : "");
  }

  function syncRequestingDepartment() {
    if (val("CrossDeptRequest") !== "Yes") setVal("RequestingDepartment", val("OwningDepartment"));
    else if (val("RequestingDepartment") === val("OwningDepartment")) setVal("RequestingDepartment", "");
  }

  function blankAssign(enquiryNo) {
    current = null;
    var s = DroneAuth.user() || {};
    setVal("WorkId", "");
    setVal("EnquiryNo", enquiryNo || "");
    applyEnquiry(val("EnquiryNo"));
    setVal("OwningDepartment", "");
    setVal("CrossDeptRequest", "No");
    syncRequestingDepartment();
    fillAssignees("");
    setVal("ProcessStage", listValues("ProcessStage", ["Enquiry"])[0]);
    setVal("DueDate", state.today || today());
    setVal("AssignedByName", s.displayName || "");
    setVal("TaskTitle", "");
    setVal("TaskDetail", "");
    setVal("Status", "Assigned");
    setVal("ManagerDecision", "Pending");
    setVal("ManagerRemarks", "");
    setVal("AssigneeRemarks", "");
    paintChrome();
    renderAssignTable();
    updateControls();
  }

  function fillRecord(record) {
    if (!record && KIND === "workassign") return blankAssign();
    current = record || null;
    record = record || {};
    ["WorkId", "EnquiryNo", "ProjectNo", "ProjectTitle", "RequestingDepartment",
      "CrossDeptRequest", "ProcessStage", "DueDate", "AssignedByName", "TaskTitle",
      "TaskDetail", "Status", "ManagerDecision", "ManagerRemarks", "AssigneeRemarks"].forEach(function (id) {
      setVal(id, record[id]);
    });
    var owner = norm(record.OwningDepartment) || norm(record.Department);
    setVal("Department", owner);
    if (KIND === "workassign") {
      var owning = document.getElementById("OwningDepartment");
      if (owning && owner && !Array.prototype.some.call(owning.options, function (opt) { return opt.value === owner; })) {
        owning.add(new Option(owner, owner));
      }
      setVal("OwningDepartment", owner);
      setVal("CrossDeptRequest", record.CrossDeptRequest || "No");
      syncRequestingDepartment();
      fillAssignees(record.AssignedToUserId);
      setVal("ManagerDecision", record.ManagerDecision || "Pending");
    }
    paintChrome();
    renderAssignTable();
    renderMyTable();
    updateControls();
  }

  function renderAssignTable() {
    var body = document.getElementById("assignBody");
    if (!body) return;
    document.getElementById("packNote").textContent = "Project PPT syncs to Google Drive when you save or authorize.";
    var projectNo = val("ProjectNo");
    var rows = (state.workAssignments || []).filter(function (row) {
      return !projectNo || row.ProjectNo === projectNo;
    });
    body.innerHTML = rows.map(function (row) {
      return "<tr data-work=\"" + esc(row.WorkId) + "\"><td>" + esc(row.WorkId) + "</td><td>" + esc(row.TaskTitle) +
        "</td><td>" + esc(row.AssignedToName) + "</td><td>" + esc(row.OwningDepartment || row.Department) + "</td><td>" + esc(row.ProcessStage) +
        "</td><td>" + esc(row.Status) + "</td><td>" + esc(row.ManagerDecision || "Pending") + "</td></tr>";
    }).join("") || '<tr><td colspan="7">No assignments yet for this project.</td></tr>';
    var existing = document.getElementById("existingDoc");
    if (existing) {
      fillSelect("existingDoc", [{ value: "", label: "New / select" }].concat(rows.map(function (row) {
        return { value: row.WorkId, label: row.WorkId + " — " + row.TaskTitle };
      })), current ? current.WorkId : "");
    }
  }

  function renderMyTable() {
    var body = document.getElementById("myWorkBody");
    if (!body) return;
    var rows = state.workAssignments;
    body.innerHTML = rows.map(function (row) {
      return "<tr data-work=\"" + esc(row.WorkId) + "\"><td>" + esc(row.WorkId) + "</td><td>" + esc(row.ProjectNo) +
        "</td><td>" + esc(row.TaskTitle) + "</td><td>" + esc(row.ProcessStage) + "</td><td>" + esc(row.Status) +
        "</td><td>" + esc(row.ManagerDecision || "Pending") + "</td></tr>";
    }).join("") || '<tr><td colspan="6">No work assigned to you yet.</td></tr>';
    var existing = document.getElementById("existingDoc");
    if (existing && KIND === "workreport") {
      fillSelect("existingDoc", [{ value: "", label: "Select assignment" }].concat(rows.map(function (row) {
        return { value: row.WorkId, label: row.WorkId + " — " + (row.ProjectTitle || row.ProjectNo) + " — " + row.TaskTitle };
      })), current ? current.WorkId : "");
    }
  }

  function selectedDeclaration() {
    var selected = document.querySelector('input[name="pendingDeclaration"]:checked');
    return selected ? selected.value : "";
  }

  function clearReview() {
    setVal("ReviewDecision", "");
    setVal("ReviewRemarks", "");
  }

  function renderDeclarations(reset) {
    var userId = norm((DroneAuth.user() || {}).userId);
    if (KIND === "workassign") {
      var keep = reset ? "" : selectedDeclaration();
      var pending = state.declarations.filter(function (row) {
        return userId && norm(row.ManagerId) === userId && norm(row.UserId) !== userId && row.Status === "Pending";
      });
      document.getElementById("pendingCount").textContent = "(" + pending.length + ")";
      document.getElementById("pendingDeclarations").innerHTML = pending.map(function (row) {
        return '<label class="declaration"><input type="radio" name="pendingDeclaration" value="' +
          esc(row.DeclarationId) + '"' + (keep === norm(row.DeclarationId) ? " checked" : "") + '><span><b>' +
          esc(row.PersonName || row.UserId) + " · " + esc(row.TaskTitle) + "</b><small>" +
          esc(projectLabel(row)) + " · Due " + esc(row.DueDate) + "</small><small>" + esc(row.TaskDetail) + "</small></span></label>";
      }).join("") || '<p class="note">No declarations awaiting your review.</p>';
      document.getElementById("reviewPanel").hidden = !pending.length;
      if (!selectedDeclaration()) clearReview();
    } else if (KIND === "workreport") {
      var mine = state.declarations.filter(function (row) { return userId && norm(row.UserId) === userId; });
      document.getElementById("myDeclarations").innerHTML = mine.map(function (row) {
        return '<div class="declaration"><strong data-status="' + esc(row.Status) + '">' + esc(row.Status) +
          "</strong> · <b>" + esc(row.TaskTitle) + "</b><p>" + esc(projectLabel(row)) + " · Due " + esc(row.DueDate) +
          "</p><p>" + esc(row.TaskDetail) + "</p><p>Manager: " + esc(row.ManagerName || row.ManagerId) +
          (row.Remarks ? " · " + esc(row.Remarks) : "") + "</p>" +
          (row.Status === "Approved" && row.WorkId ? '<a href="08_My_Work.html?work=' +
            encodeURIComponent(row.WorkId) + '">Open ' + esc(row.WorkId) + "</a>" : "") + "</div>";
      }).join("") || '<p class="note">You have not declared any work yet.</p>';
    }
  }

  function renderDaily(previous, savedKind) {
    var date = document.getElementById("dailyDate");
    date.textContent = date.dateTime = state.today;
    warn("dailyWarning", state.today ? "" : "Today's date is unavailable. Reload before saving a daily report.");
    warn("declareWarning", state.enquiries.length ? "" : "No projects are available for declarations.");
    ["Plan", "Update"].forEach(function (kind) {
      var id = "Daily" + kind;
      // Saving one part of the page must not replace a draft in another.
      if (!previous || previous.today !== state.today || savedKind === kind || val(id) === norm(previous.daily[kind])) {
        setVal(id, state.daily[kind]);
      }
      updateDailyStatus(kind);
    });
  }

  function updateDailyStatus(kind) {
    var id = kind === "Plan" ? "planStatus" : "updateStatus";
    var saved = norm(state.daily[kind]);
    document.getElementById(id).textContent = val("Daily" + kind) !== saved ? "Unsaved changes" : saved ? "Saved" : "Not saved";
  }

  function updateControls() {
    var locked = busy || !ready;
    var editable = !locked && DroneAuth.can(KIND, "edit");
    var submitted = current && current.Status === "Submitted";
    var approved = current && current.Status === "Approved";
    var canChange = editable && !submitted && !approved;
    document.getElementById("btnReload").disabled = busy;
    document.querySelectorAll("#docForm select, #docForm textarea:not([readonly]), #docForm input:not([readonly])").forEach(function (field) {
      field.disabled = field.id === "existingDoc" ? locked : !editable;
    });
    if (KIND === "workassign") {
      var reviewing = editable && !!selectedDeclaration();
      var restricted = current && current.CanManage !== true;
      canChange = canChange && !restricted;
      var canAuthorize = editable && !restricted && submitted && norm(current.AssignedToUserId) !== norm(DroneAuth.user().userId);
      document.querySelectorAll("#assignmentFields select, #assignmentFields input:not([readonly]), #assignmentFields textarea").forEach(function (field) {
        field.disabled = !canChange;
      });
      warn("assignmentWarning", restricted ? "View only. The owning or assigning manager must handle this task." :
        approved ? "Approved work is closed." : submitted && !canAuthorize ? "Another authorized manager must review this submission." :
        submitted ? "Submitted work must be reviewed before editing." :
        ready && !state.enquiries.length ? "No projects are available. Check your project access." : "");
      document.getElementById("btnNew").disabled = !editable;
      document.getElementById("btnSave").disabled = !canChange || !val("AssignedToUserId") || !val("EnquiryNo");
      document.getElementById("ManagerDecision").disabled = !canAuthorize;
      document.getElementById("ManagerRemarks").disabled = !canAuthorize;
      document.getElementById("btnAuthorize").disabled = !canAuthorize || val("ManagerDecision") === "Pending";
      document.getElementById("btnSyncPack").disabled = !editable || !DroneAuth.can("projectpack", "edit") || !val("ProjectNo");
      document.getElementById("RequestingDepartment").disabled = !canChange || val("CrossDeptRequest") !== "Yes";
      var assignee = document.getElementById("AssignedToUserId");
      assignee.disabled = !canChange || assignee.options.length < 2;
      document.getElementById("ReviewDecision").disabled = !reviewing;
      document.getElementById("ReviewRemarks").disabled = !reviewing;
      document.getElementById("btnReviewDeclaration").disabled = !reviewing || !val("ReviewDecision");
    } else if (KIND === "workreport") {
      warn("assignmentWarning", approved ? "Approved work is closed." : submitted ? "Submitted for manager review." :
        !current ? "Select an assignment to enter completion remarks." : "");
      document.getElementById("btnSubmitWork").disabled = !canChange || !current;
      document.getElementById("AssigneeRemarks").disabled = !canChange || !current;
      ["DailyPlan", "DailyUpdate", "btnPlan", "btnEod"].forEach(function (id) {
        document.getElementById(id).disabled = !editable || !state.today;
      });
      ["DeclareEnquiryNo", "DeclareTaskTitle", "DeclareTaskDetail", "DeclareDueDate", "btnDeclare"].forEach(function (id) {
        document.getElementById(id).disabled = !editable || !state.enquiries.length;
      });
    } else {
      document.getElementById("btnSyncPack").disabled = !editable;
    }
  }

  function renderPacks() {
    var body = document.getElementById("packBody");
    if (!body) return;
    var packs = state.projectPacks || [];
    body.innerHTML = packs.map(function (row) {
      return "<tr data-project=\"" + esc(row.ProjectNo) + "\"><td>" + esc(row.ProjectNo) + "</td><td>" + esc(row.ProjectTitle) +
        "</td><td>" + esc(row.UpdatedAt) + "</td><td>" + esc(row.UpdatedBy) +
        '</td><td><a href="' + esc(row.SlidesUrl || "#") + '" target="_blank" rel="noopener">Slides</a> · ' +
        '<a href="' + esc(row.PptxUrl || "#") + '" target="_blank" rel="noopener">PPT</a></td></tr>';
    }).join("") || '<tr><td colspan="5">No packs yet. Assign work or click Refresh pack.</td></tr>';
  }

  function collectAssign() {
    var owner = val("OwningDepartment");
    var userId = val("AssignedToUserId");
    var assignee = departmentUsers().find(function (row) { return norm(row.UserId) === userId; });
    return {
      WorkId: val("WorkId"),
      EnquiryNo: val("EnquiryNo"),
      ProjectNo: val("ProjectNo"),
      ProjectTitle: val("ProjectTitle"),
      Department: owner,
      OwningDepartment: owner,
      RequestingDepartment: val("CrossDeptRequest") === "Yes" ? val("RequestingDepartment") : owner,
      CrossDeptRequest: val("CrossDeptRequest") || "No",
      ProcessStage: val("ProcessStage"),
      DueDate: val("DueDate"),
      AssignedToUserId: assignee ? userId : "",
      AssignedToName: assignee ? norm(assignee.DisplayName) : "",
      TaskTitle: val("TaskTitle"),
      TaskDetail: val("TaskDetail"),
      Status: val("Status") || "Assigned",
      ManagerDecision: val("ManagerDecision") || "Pending",
      ManagerRemarks: val("ManagerRemarks"),
      AssigneeRemarks: val("AssigneeRemarks")
    };
  }

  function adopt(data) {
    state = {
      settings: data.settings || {}, enquiries: data.enquiries || [], users: data.users || [],
      workAssignments: data.workAssignments || [], declarations: data.declarations || [],
      today: norm(data.today), daily: data.daily || {}, projectPacks: data.projectPacks || [], lists: data.lists || {}
    };
    fillCommon();
  }

  function findWork(id) {
    return id && state.workAssignments.find(function (row) { return norm(row.WorkId) === id; });
  }

  function clearDeclaration() {
    ["DeclareEnquiryNo", "DeclareTaskTitle", "DeclareTaskDetail", "DeclareDueDate"].forEach(function (id) {
      setVal(id, "");
    });
  }

  function setBusy(message) {
    busy = !!message;
    updateControls();
    if (busy) DroneAuth.showLoading(message);
    else DroneAuth.hideLoading();
  }

  async function load() {
    if (busy) return;
    ready = false;
    setBusy("Loading work…");
    try {
      if (KIND === "projectpack" && !DroneAuth.isExecutive()) {
        throw new Error("Only CEO / COO / CTO / Management can view project packs.");
      }
      var data = await DroneAuth.bootstrap(KIND);
      if (!data) return;
      adopt(data);
      applyLogo();
      paintChrome();
      renderDeclarations(true);
      var params = new URLSearchParams(location.search);
      var workId = params.get("work");
      var row = findWork(workId);
      if (KIND === "workassign") {
        if (row) fillRecord(row);
        else blankAssign(params.get("enq"));
      } else if (KIND === "workreport") {
        clearDeclaration();
        renderDaily();
        fillRecord(workId ? row : state.workAssignments[0]);
      } else {
        renderPacks();
      }
      ready = true;
      DroneAuth.decorateChrome();
      if (workId && !row) setStatus("That assignment is unavailable. Select another assignment.", true);
      else setStatus("Loaded.");
    } catch (err) {
      setStatus(err.message || String(err), true);
    } finally {
      setBusy("");
    }
  }

  function refreshAfterSave(action, record, result) {
    var previous = state;
    var workId = val("WorkId");
    // Explicit pack sync returns projectpack data even when launched from Assign work.
    if (action !== "syncProjectPack" || KIND === "projectpack") adopt(result.data);
    renderDeclarations(action === "reviewDeclaration");
    if (KIND === "workreport") {
      renderDaily(previous, record.Kind);
      if (action === "declareWork") clearDeclaration();
    }
    if (KIND === "projectpack") {
      renderPacks();
    } else if (action === "saveWorkAssignment" || action === "authorizeWork" || action === "submitWorkReport") {
      fillRecord(findWork(norm(result.record && result.record.WorkId) || workId));
    } else if (KIND === "workreport") {
      var remarks = val("AssigneeRemarks");
      var dirty = current && remarks !== norm(current.AssigneeRemarks);
      fillRecord(findWork(workId));
      if (dirty && current) setVal("AssigneeRemarks", remarks);
    } else if (workId && !findWork(workId)) {
      blankAssign();
    } else {
      // Reviewing a declaration must not overwrite an assignment being drafted.
      current = findWork(workId) || null;
      applyEnquiry(val("EnquiryNo"));
      syncRequestingDepartment();
      fillAssignees(val("AssignedToUserId"));
      renderAssignTable();
    }
    if (result.pack) {
      setVal("SlidesUrl", result.pack.SlidesUrl || "");
      setVal("PptxUrl", result.pack.PptxUrl || "");
      var note = document.getElementById("packNote");
      if (note && result.pack.PptxUrl) {
        note.innerHTML = 'Project pack ready: <a href="' + esc(result.pack.SlidesUrl) + '" target="_blank" rel="noopener">Open Slides</a> · <a href="' + esc(result.pack.PptxUrl) + '" target="_blank" rel="noopener">Download PPT</a>';
      }
    }
  }

  async function save(action, record, message, extra) {
    if (busy || !ready) return;
    if (!DroneAuth.can(KIND, "edit") || (action === "syncProjectPack" && !DroneAuth.can("projectpack", "edit"))) {
      return setStatus("Your role cannot make this change.", true);
    }
    setBusy(message);
    try {
      var result = await DroneAuth.cloudRequest(action, Object.assign({ record: record }, extra), 45000);
      DroneAuth.clearBootCache();
      if (!DroneAuth.applySession(result.data.session)) return;
      refreshAfterSave(action, record, result);
      DroneAuth.decorateChrome();
      setStatus(result.message || "Saved.");
    } catch (err) {
      setStatus(err.message || String(err), true);
    } finally {
      setBusy("");
    }
  }

  function bindDeclarations() {
    if (KIND === "workassign") {
      document.getElementById("pendingDeclarations").addEventListener("change", function () {
        clearReview();
        updateControls();
      });
      document.getElementById("ReviewDecision").addEventListener("change", updateControls);
      document.getElementById("btnReviewDeclaration").addEventListener("click", function () {
        var id = selectedDeclaration();
        var decision = val("ReviewDecision");
        if (!id || ["Approved", "Rejected"].indexOf(decision) < 0) return setStatus("Select a declaration and decision.", true);
        save("reviewDeclaration", { DeclarationId: id, Decision: decision, Remarks: val("ReviewRemarks") }, "Saving review…");
      });
    } else if (KIND === "workreport") {
      document.getElementById("btnDeclare").addEventListener("click", function () {
        var record = {
          EnquiryNo: val("DeclareEnquiryNo"), TaskTitle: val("DeclareTaskTitle"),
          TaskDetail: val("DeclareTaskDetail"), DueDate: val("DeclareDueDate")
        };
        if (!record.EnquiryNo || !record.TaskTitle || !record.TaskDetail || !record.DueDate) {
          return setStatus("Choose a project and enter a title, details and deadline.", true);
        }
        save("declareWork", record, "Submitting declaration…");
      });
      ["Plan", "Update"].forEach(function (kind) {
        var button = document.getElementById(kind === "Plan" ? "btnPlan" : "btnEod");
        document.getElementById("Daily" + kind).addEventListener("input", function () { updateDailyStatus(kind); });
        button.addEventListener("click", function () {
          var text = val("Daily" + kind);
          if (!state.today) return setStatus("Reload to get today's date.", true);
          if (!text) return setStatus(kind === "Plan" ? "Enter your daily plan." : "Enter your end-of-day update.", true);
          save("saveDaily", { Kind: kind, Text: text, Date: state.today }, "Saving daily report…");
        });
      });
    }
  }

  function bind() {
    bindDeclarations();
    var form = document.getElementById("docForm");
    if (form) form.addEventListener("submit", function (ev) { ev.preventDefault(); });
    var enq = document.getElementById("EnquiryNo");
    if (enq) enq.addEventListener("change", function () {
      if (KIND === "workassign" && current) return blankAssign(val("EnquiryNo"));
      applyEnquiry(val("EnquiryNo"));
      renderAssignTable();
      updateControls();
      if (KIND === "projectpack") {
        var pack = (state.projectPacks || []).find(function (row) { return row.ProjectNo === val("ProjectNo"); });
        setVal("SlidesUrl", pack ? pack.SlidesUrl : "");
        setVal("PptxUrl", pack ? pack.PptxUrl : "");
      }
    });
    if (KIND === "workassign") {
      document.getElementById("ManagerDecision").addEventListener("change", updateControls);
      document.getElementById("OwningDepartment").addEventListener("change", function () {
        syncRequestingDepartment();
        fillAssignees("");
        updateControls();
      });
      document.getElementById("CrossDeptRequest").addEventListener("change", function () {
        syncRequestingDepartment();
        updateControls();
      });
      document.getElementById("AssignedToUserId").addEventListener("change", function () {
        if (val("AssignedToUserId")) warn("assigneeWarning", "");
        updateControls();
      });
    }
    var existing = document.getElementById("existingDoc");
    if (existing) existing.addEventListener("change", function () {
      fillRecord(findWork(existing.value));
    });
    document.querySelectorAll("#assignBody, #myWorkBody").forEach(function (tbl) {
      tbl && tbl.addEventListener("click", function (ev) {
        var tr = ev.target.closest("tr[data-work]");
        if (!tr || !ready || busy) return;
        fillRecord(findWork(tr.getAttribute("data-work")));
      });
    });

    var btnNew = document.getElementById("btnNew");
    if (btnNew) btnNew.addEventListener("click", function () { blankAssign(); });

    var btnSave = document.getElementById("btnSave");
    if (btnSave) btnSave.addEventListener("click", function () {
      var record = collectAssign();
      if (!record.EnquiryNo) return setStatus("Choose the project.", true);
      if (!record.TaskTitle) return setStatus("Enter the task title.", true);
      if (!record.AssignedToUserId) return setStatus("Choose an active user in the owning department.", true);
      if (record.CrossDeptRequest === "Yes" && (!record.RequestingDepartment || record.RequestingDepartment === record.OwningDepartment)) {
        return setStatus("Choose a different requesting department for a cross-department request.", true);
      }
      save("saveWorkAssignment", record, "Saving assignment & syncing project pack…", { previousId: current && current.WorkId || "" });
    });

    var btnAuth = document.getElementById("btnAuthorize");
    if (btnAuth) btnAuth.addEventListener("click", function () {
      if (!val("WorkId")) return setStatus("Select an assignment first.", true);
      save("authorizeWork", {
        WorkId: val("WorkId"), ManagerDecision: val("ManagerDecision"), ManagerRemarks: val("ManagerRemarks")
      }, "Authorizing…", { previousId: val("WorkId") });
    });

    var btnSubmit = document.getElementById("btnSubmitWork");
    if (btnSubmit) btnSubmit.addEventListener("click", function () {
      if (!val("WorkId")) return setStatus("Select an assignment.", true);
      if (!val("AssigneeRemarks")) return setStatus("Add your remarks before submit.", true);
      save("submitWorkReport", { WorkId: val("WorkId"), AssigneeRemarks: val("AssigneeRemarks") },
        "Submitting…", { previousId: val("WorkId") });
    });

    function syncPack() {
      if (!val("ProjectNo") && KIND !== "projectpack") return setStatus("Choose a project first.", true);
      var projectNo = val("ProjectNo");
      if (KIND === "projectpack" && !projectNo) {
        applyEnquiry(val("EnquiryNo"));
        projectNo = val("ProjectNo");
      }
      if (!projectNo) return setStatus("Choose a project.", true);
      save("syncProjectPack", { ProjectNo: projectNo }, "Syncing Google Slides / PPT…", { projectNo: projectNo });
    }
    var btnSync = document.getElementById("btnSyncPack");
    if (btnSync) btnSync.addEventListener("click", syncPack);

    var btnOpen = document.getElementById("btnOpenPack");
    if (btnOpen) btnOpen.addEventListener("click", function () {
      var url = val("SlidesUrl");
      if (!url) return setStatus("Select a project with a pack, or refresh first.", true);
      window.open(url, "_blank", "noopener");
    });
    var btnDl = document.getElementById("btnDownloadPpt");
    if (btnDl) btnDl.addEventListener("click", function () {
      var url = val("PptxUrl");
      if (!url) return setStatus("Select a project with a pack, or refresh first.", true);
      window.open(url, "_blank", "noopener");
    });

    var packBody = document.getElementById("packBody");
    if (packBody) packBody.addEventListener("click", function (ev) {
      var tr = ev.target.closest("tr[data-project]");
      if (!tr) return;
      var projectNo = tr.getAttribute("data-project");
      var pack = (state.projectPacks || []).find(function (row) { return row.ProjectNo === projectNo; });
      if (!pack) return;
      setVal("ProjectNo", pack.ProjectNo);
      setVal("ProjectTitle", pack.ProjectTitle);
      setVal("EnquiryNo", pack.EnquiryNo || "");
      setVal("SlidesUrl", pack.SlidesUrl || "");
      setVal("PptxUrl", pack.PptxUrl || "");
    });

    var reload = document.getElementById("btnReload");
    if (reload) reload.addEventListener("click", load);
  }

  var cfg = window.DRONE_DOC_CONFIG || {};
  var box = document.getElementById("webAppUrl");
  if (!box) {
    box = document.createElement("input");
    box.type = "hidden";
    box.id = "webAppUrl";
    document.body.appendChild(box);
  }
  try {
    if (cfg.webAppUrl) localStorage.setItem("droneDoc.webAppUrl", cfg.webAppUrl);
    box.value = (cfg.webAppUrl || localStorage.getItem("droneDoc.webAppUrl") || "").trim();
  } catch (e) { box.value = cfg.webAppUrl || ""; }

  bind();
  DroneAuth.decorateChrome();
  load();
}());
