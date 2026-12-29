(function () {
  "use strict";

  if (!window.DroneAuth || !DroneAuth.requireLogin()) return;

  const $ = id => document.getElementById(id);
  const text = value => String(value == null ? "" : value).trim();
  const value = id => text($(id).value);
  const esc = value => text(value).replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[c]);
  const statuses = {
    Activity: ["Open", "In progress", "Blocked", "Done"],
    Proposal: ["Draft", "In review", "Approved", "Rejected"]
  };
  const rupees = new Intl.NumberFormat("en-IN", {
    style: "currency", currency: "INR", minimumFractionDigits: 0, maximumFractionDigits: 2
  });
  const dateFormat = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" });
  const projectParam = new URLSearchParams(location.search).get("project");
  const userId = DroneAuth.user().userId;
  let state, editing, busy = false;
  let owners = new Map(), projects = new Map();

  function allowed(mode) {
    const user = DroneAuth.user();
    return user && user.userId === userId && DroneAuth.token() &&
      ["CEO", "COO", "CTO"].includes(user.role) && DroneAuth.can("executive", mode);
  }

  function status(message, bad = false) {
    $("status").textContent = message;
    $("status").classList.toggle("bad", bad);
    $("editMessage").textContent = bad ? message : "";
  }

  function lock() {
    $("workspace").hidden = true;
    $("editor").close();
    state = editing = null;
    status("Executive access required. Check your account and FormAccess.", true);
  }

  async function request(action, record) {
    const writing = action !== "bootstrap";
    if (busy) return;
    if (!allowed(writing ? "edit" : "view")) return lock();
    const token = DroneAuth.token();
    busy = true;
    $("btnReload").disabled = true;
    $("workspace").inert = true;
    $("itemForm").inert = true;
    $("saveItem").textContent = "Saving…";
    $("saveItem").disabled = $("cancel").disabled = true;
    if (!writing) $("workspace").hidden = true;
    if (!$("editor").open) DroneAuth.showLoading(writing ? "Recording approval…" : "Loading executive operations…");
    status(writing ? "Saving…" : "Loading…");
    try {
      const result = writing ? await DroneAuth.cloudRequest(action, { record }, 45000) : await DroneAuth.bootstrap("executive");
      if (!result) {
        if (state) $("workspace").hidden = false;
        status("Executive data could not be loaded. Sign in again or reload.", true);
        return;
      }
      if (token !== DroneAuth.token()) return lock();
      if (writing) {
        DroneAuth.clearBootCache();
        $("editor").close();
      }
      const data = writing ? result.data : result;
      if (!data?.ok || !data.session || !Array.isArray(data.items)) {
        lock();
        throw new Error(writing ? "Saved. Reload to see the latest records." : "Executive data unavailable. Check the cloud deployment.");
      }
      if (writing && !DroneAuth.applySession(data.session)) return lock();
      if (!allowed("view")) return lock();
      state = data;
      render();
      $("workspace").hidden = false;
      status(result.message || (writing ? "Saved." : "Executive data loaded."));
    } catch (error) {
      if (token !== DroneAuth.token()) return lock();
      const message = error.message || String(error);
      if (/session|login|sign in|token/i.test(message)) {
        lock();
        DroneAuth.clearSession();
        location.href = DroneAuth.loginHref();
      } else {
        if (/permission|access|not authori[sz]ed|cannot edit|inactive|only CEO/i.test(message)) lock();
        else if (state) $("workspace").hidden = false;
        status(message, true);
      }
    } finally {
      busy = false;
      $("workspace").inert = false;
      $("itemForm").inert = false;
      $("btnReload").disabled = false;
      $("saveItem").disabled = $("cancel").disabled = false;
      $("saveItem").textContent = "Save";
      DroneAuth.hideLoading();
    }
  }

  function dateKey(v) {
    return text(v).slice(0, 10);
  }

  function dateLabel(v) {
    const date = new Date(dateKey(v) + "T00:00:00");
    return isNaN(date.getTime()) ? text(v) || "—" : dateFormat.format(date);
  }

  function fill(id, entries, placeholder, selected = value(id)) {
    const select = $(id);
    select.replaceChildren();
    if (placeholder) select.add(new Option(placeholder, ""));
    for (const [key, label] of entries) select.add(new Option(label, key));
    if ([...select.options].some(option => option.value === selected)) select.value = selected;
  }

  function deadline(item) {
    const due = dateKey(item.DueDate);
    if (!due || ["Done", "Approved", "Rejected"].includes(item.Status)) return "";
    const today = dateKey(state.today);
    return due < today ? "Overdue" : due === today ? "Due today" : "Upcoming";
  }

  function renderMetrics() {
    const activities = state.items.filter(i => i.Kind === "Activity" && i.Status !== "Done");
    const pending = state.items.filter(i => i.Kind === "Proposal" && ["Draft", "In review"].includes(i.Status));
    const overdue = state.items.filter(i => deadline(i) === "Overdue").length;
    const blocked = activities.filter(i => i.Status === "Blocked").length;
    const metrics = [
      ["Open activities", activities.length, blocked + " blocked"],
      ["Overdue items", overdue, "Activities & proposals", overdue > 0],
      ["Pending proposals", pending.length, "Draft or in review"],
      ["Pending value", rupees.format(pending.reduce((total, i) => total + (Number(i.Amount) || 0), 0)), "INR · pending proposals"],
      ["Daily reports", state.dailyReports.filter(r => text(r.Plan)).length + " plans",
        state.dailyReports.filter(r => text(r.Update)).length + " EOD updates"]
    ];
    $("metrics").innerHTML = metrics.map(([label, count, sub, warning]) =>
      `<div class="dash-card"><div class="l">${esc(label)}</div>
       <div class="n${warning ? " late" : ""}">${esc(count)}</div><div class="muted">${esc(sub)}</div></div>`
    ).join("");
  }

  function fillStatuses() {
    const list = statuses[value("kindFilter")] || [...statuses.Activity, ...statuses.Proposal];
    fill("statusFilter", list.map(s => [s, s]), "All statuses");
  }

  function renderItems() {
    const query = value("search").toLowerCase();
    const kind = value("kindFilter"), owner = value("ownerFilter"), filter = value("statusFilter"), due = value("dueFilter");
    const rows = state.items.filter(i =>
      (!kind || i.Kind === kind) && (!owner || text(i.OwnerId) === owner) &&
      (!filter || i.Status === filter) && (!due || deadline(i) === due) &&
      [i.Title, i.ItemId, i.Notes, i.ProjectNo, projects.get(text(i.ProjectNo))?.ProjectTitle,
        i.OwnerId, owners.get(text(i.OwnerId))].join(" ").toLowerCase().includes(query)
    );
    rows.sort((a, b) => Number(!deadline(a)) - Number(!deadline(b)) || dateKey(a.DueDate).localeCompare(dateKey(b.DueDate)));
    $("itemCount").textContent = `${rows.length} of ${state.items.length} items · Open deadlines first`;
    const editable = allowed("edit");
    $("items").innerHTML = rows.map(i => {
      const timing = deadline(i);
      const flag = timing === "Overdue" || timing === "Due today" ? timing : "";
      const tone = ["Blocked", "Rejected"].includes(i.Status) ? "red" : ["Done", "Approved"].includes(i.Status) ? "green" : "";
      const project = projects.get(text(i.ProjectNo));
      return `<article class="item">
        <div class="description">
          <div class="kicker">${esc(i.Kind)}${i.ProjectNo ? " · " + esc(i.ProjectNo) : ""}</div>
          <h3>${esc(i.Title)}</h3>
          ${project?.ProjectTitle ? `<div class="muted">${esc(project.ProjectTitle)}</div>` : ""}
          ${i.Notes ? `<details><summary>Notes</summary><div class="copy">${esc(i.Notes)}</div></details>` : ""}
        </div>
        <div><small>Owner</small>${esc(owners.get(text(i.OwnerId)) || i.OwnerId || "Unassigned")}</div>
        <div><small>Deadline</small>${esc(dateLabel(i.DueDate))}${flag ? `<strong class="late">${flag}</strong>` : ""}</div>
        <div><small>Status</small><span class="pill ${tone}">${esc(i.Status)}</span></div>
        <div><small>${i.Kind === "Proposal" ? "Value · INR" : "Updated"}</small>
          ${i.Kind === "Proposal" ? esc(rupees.format(Number(i.Amount) || 0)) : esc(dateLabel(i.UpdatedAt))}</div>
        ${editable ? `<button type="button" data-edit="${esc(i.ItemId)}" aria-label="Edit ${esc(i.Title)}">Edit</button>` : ""}
      </article>`;
    }).join("") || `<p class="empty">${state.items.length ? "No matches. Reset the filters to see all items." : "No activities or proposals yet."}</p>`;
  }

  function editItem(kind, item) {
    if (busy || !allowed("edit") || !statuses[kind]) return;
    editing = item || { Kind: kind };
    $("editMessage").textContent = "";
    $("editTitle").textContent = (item ? "Edit " : "New ") + kind.toLowerCase();
    $("title").value = editing.Title || "";
    $("due").value = dateKey(editing.DueDate);
    $("notes").value = editing.Notes || "";
    $("amountField").hidden = $("amount").disabled = kind !== "Proposal";
    $("amount").value = editing.Amount ?? "";
    fill("itemStatus", statuses[kind].map(s => [s, s]), null, editing.Status || statuses[kind][0]);
    fill("owner", owners, "Select owner", text(editing.OwnerId));
    fill("project", projectOptions(), "No linked project", text(editing.ProjectNo));
    if (editing.ProjectNo && !value("project")) {
      $("project").add(new Option(editing.ProjectNo, editing.ProjectNo, true, true));
    }
    $("editor").showModal();
  }

  function saveItem(event) {
    event.preventDefault();
    if (!editing || !value("title")) return status("Enter a title.", true);
    const record = {
      Kind: editing.Kind, Title: value("title"), OwnerId: value("owner"),
      DueDate: value("due"), Status: value("itemStatus"), Notes: value("notes"),
      ProjectNo: value("project"), Amount: editing.Kind === "Proposal" ? Number(value("amount")) : ""
    };
    if (editing.ItemId != null) {
      record.ItemId = editing.ItemId;
      record.Revision = editing.Revision;
    }
    request("saveExecutive", record);
  }

  function projectOptions() {
    return [...projects].map(([no, p]) => [no, [no, p.ProjectTitle].filter(Boolean).join(" · ")]);
  }

  function renderApprovals() {
    $("gateForm").hidden = true;
    $("gateList").replaceChildren();
    $("evidence").value = "";
    const no = value("gateProject"), project = projects.get(no);
    if (!project) {
      $("projectSummary").textContent = projects.size ? "Select a project to review its gates." : "No projects available.";
      return;
    }
    const history = new Map(state.approvals.filter(a => text(a.ProjectNo) === no && text(a.GateIndex) &&
      a.ApprovedBy && a.ApprovedAt).map(a => [Number(a.GateIndex), a]));
    // The server also credits approved enquiries that predate the approval ledger.
    const next = project.GateCount;
    const ready = Number.isInteger(next) && state.gates[next]?.Label === project.NextGate && !history.has(next);
    const pct = project.Progress;
    const progress = Number.isFinite(pct) && pct >= 0 && pct <= 100
      ? `<progress aria-label="Approval progress" max="100" value="${pct}"></progress><strong>${pct}%</strong>` : "Progress unavailable";
    const subtitle = !state.gates.length ? "No gates configured" : next === state.gates.length ? "All gates approved" :
      ready ? `Next: ${esc(project.NextGate)}` : "Approval history changed. Reload to continue.";
    $("projectSummary").innerHTML = `<div class="progress">${progress}
      <span>${esc(next)} / ${state.gates.length} approved · ${subtitle}</span></div>`;
    $("gateList").innerHTML = state.gates.map((gate, index) => {
      const approved = index < next;
      const approval = approved && history.get(index);
      const current = ready && index === next;
      const detail = approval ? `Approved · ${esc(approval.ApprovedBy)} · ${esc(approval.ApprovedAt)}` :
        approved ? "Approved · No separate sign-off recorded" : current ? "Awaiting approval" : "Locked";
      return `<li class="${approved ? "approved" : current ? "current" : ""}">
        <div class="step">${index + 1}</div>
        <div><strong>${esc(gate.Label)}</strong> · ${esc(gate.Weight)}%
          <div class="muted">${detail}</div>
          ${approval ? `<div class="copy">${esc(approval.Evidence)}</div>` : ""}
        </div></li>`;
    }).join("");
    if (ready && allowed("edit")) {
      $("gateForm").hidden = false;
      $("nextGate").textContent = project.NextGate;
    }
  }

  function approveGate(event) {
    event.preventDefault();
    if (busy || $("gateForm").hidden || !allowed("edit")) return;
    const ProjectNo = value("gateProject"), project = projects.get(ProjectNo);
    const GateIndex = project.GateCount;
    const Evidence = value("evidence");
    if (!Evidence) {
      $("evidence").focus();
      return status("Enter evidence or notes before approval.", true);
    }
    const label = state.gates[GateIndex].Label;
    if (window.confirm(`Approve gate ${GateIndex + 1} for ${ProjectNo}?\n\n${label}\n${Evidence}\n\nThis records your approval and updates project progress.`)) {
      request("approveGate", { ProjectNo, GateIndex, Evidence });
    }
  }

  function renderReports() {
    const query = value("teamSearch").toLowerCase(), filter = value("reportFilter");
    const rows = state.dailyReports.filter(r => {
      if (![r.PersonName, r.Department].join(" ").toLowerCase().includes(query)) return false;
      if (filter === "Missing plan") return !text(r.Plan);
      if (filter === "Missing EOD") return !text(r.Update);
      return !filter || (text(r.Plan) && text(r.Update));
    });
    $("reportCount").textContent = `${dateLabel(state.today)} · ${rows.length} of ${state.dailyReports.length} reports`;
    const entry = (label, content, time) => `<div><small>${label} ${esc(time)}</small>
      ${text(content) ? `<div class="copy">${esc(content)}</div>` : '<span class="pill">Not submitted</span>'}</div>`;
    $("reports").innerHTML = rows.map(r => `<article class="report">
      <div><h3>${esc(r.PersonName)}</h3><div class="muted">${esc(r.Department)}</div></div>
      ${entry("Daily plan", r.Plan, r.PlanAt)}${entry("End of day", r.Update, r.UpdateAt)}</article>`).join("") ||
      `<p class="empty">${state.dailyReports.length ? "No reports match these filters." : "No team reports available for today."}</p>`;
  }

  function render() {
    DroneAuth.decorateChrome();
    const user = DroneAuth.user();
    $("businessDate").textContent = dateLabel(state.today);
    $("userLine").textContent = `${user.displayName} · ${user.role}${allowed("edit") ? "" : " · View only"}`;
    $("newActions").hidden = !allowed("edit");
    owners = new Map(state.users.map(u => [text(u.UserId), [u.DisplayName || u.UserId, u.Department || u.Role].filter(Boolean).join(" · ")]));
    projects = new Map(state.enquiries.filter(p => text(p.ProjectNo)).map(p => [text(p.ProjectNo), p]));
    fill("ownerFilter", owners, "All owners");
    fillStatuses();
    fill("gateProject", projectOptions(), projects.size ? "Select project" : "No projects", value("gateProject") || projectParam);
    renderMetrics();
    renderItems();
    renderApprovals();
    renderReports();
  }

  function showPanel(id) {
    document.querySelectorAll(".dash-view-btn").forEach(button => {
      const panel = button.getAttribute("aria-controls");
      button.classList.toggle("on", panel === id);
      button.setAttribute("aria-pressed", String(panel === id));
      $(panel).hidden = panel !== id;
    });
  }

  if (!allowed("view")) return lock();
  DroneAuth.decorateChrome();
  document.querySelectorAll(".dash-view-btn").forEach(button => {
    button.addEventListener("click", () => showPanel(button.getAttribute("aria-controls")));
  });
  if (projectParam) showPanel("approvals");
  $("filters").addEventListener("input", event => {
    if (event.target.id === "kindFilter") fillStatuses();
    renderItems();
  });
  $("clearFilters").addEventListener("click", () => {
    $("filters").querySelectorAll("input, select").forEach(field => { field.value = ""; });
    fillStatuses();
    renderItems();
  });
  $("newActions").addEventListener("click", event => editItem(event.target.dataset.new));
  $("items").addEventListener("click", event => {
    const id = event.target.dataset.edit;
    if (!id) return;
    const item = state.items.find(i => text(i.ItemId) === id);
    if (item) editItem(item.Kind, item);
  });
  $("itemForm").addEventListener("submit", saveItem);
  $("cancel").addEventListener("click", () => $("editor").close());
  $("editor").addEventListener("cancel", event => { if (busy) event.preventDefault(); });
  $("gateProject").addEventListener("change", renderApprovals);
  $("gateForm").addEventListener("submit", approveGate);
  $("teamSearch").addEventListener("input", renderReports);
  $("reportFilter").addEventListener("change", renderReports);
  $("btnReload").addEventListener("click", () => request("bootstrap"));
  window.addEventListener("pagehide", () => { $("editor").close(); });
  request("bootstrap");
}());
