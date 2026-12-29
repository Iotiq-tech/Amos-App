(function () {
  "use strict";
  if (!window.DroneAuth || !DroneAuth.requireLogin()) return;

  var ROLES = [
    ["CEO", "Company lead", "Executive overview, dashboard and project packs"],
    ["COO", "Oversees operations across departments", "Executive overview, dashboard, assign work and project packs"],
    ["CTO", "Assigns projects to teams", "Executive overview, dashboard, assign work and project packs"],
    ["HR", "Staff supervision", "Review assignments, send reminders and prepare weekly reports"],
    ["Department managers", "Work allocation and review", "Assign eligible staff, review declarations and authorize completion"],
    ["Team members", "Daily planning and delivery", "Declare work, record plans and updates, submit completed tasks"]
  ];

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  }

  document.getElementById("roleBody").innerHTML = ROLES.map(function (row) {
    return "<tr><td>" + esc(row[0]) + "</td><td>" + esc(row[1]) + "</td><td>" + esc(row[2]) + "</td></tr>";
  }).join("");

  function paintPeople_(data) {
    var users = (data.users || []).filter(function (u) {
      return String(u.Active || "Yes").toLowerCase() !== "no";
    });
    document.getElementById("leadership").textContent = ["CEO", "COO", "CTO"].map(function (role) {
      var names = users.filter(function (u) { return u.Role === role; }).map(function (u) { return u.DisplayName; });
      return role + ": " + (names.join(", ") || "Not assigned");
    }).join(" · ");
    document.getElementById("peopleBody").innerHTML = users.map(function (u) {
      return "<tr><td>" + esc(u.DisplayName) + "</td><td>" + esc(u.Role) + "</td><td>" + esc(u.Department || "—") +
        "</td><td>" + esc(u.ReportsTo || "—") + "</td><td>" + esc(u.OrgLevel || "—") + "</td></tr>";
    }).join("") || '<tr><td colspan="5">No users in cloud sheet yet.</td></tr>';
  }

  async function loadPeople() {
    DroneAuth.showLoading("Loading team structure…");
    try {
      var data = await DroneAuth.bootstrap("orgchart");
      if (!data) return;
      paintPeople_(data);
      DroneAuth.decorateChrome();
    } catch (err) {
      document.getElementById("peopleBody").innerHTML = '<tr><td colspan="5">' + esc(err.message || "Connect cloud to list users.") + "</td></tr>";
    } finally {
      DroneAuth.hideLoading();
    }
  }

  DroneAuth.decorateChrome();
  loadPeople();
}());