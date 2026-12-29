"""Add the executive and reporting tabs to a private copy of an exported AMOS workbook."""
import argparse
import json
from pathlib import Path

from openpyxl import load_workbook
from openpyxl.styles import Font, PatternFill
from openpyxl.utils import get_column_letter

ROOT = Path(__file__).resolve().parent
ADMIN = ROOT / "AMOS_Admin"


def records(sheet):
    return [tuple(row) for row in sheet.values if row and row[0] is not None]


def upgrade(source, target):
    if target.exists() or target.resolve().parent != ADMIN.resolve():
        raise ValueError("Choose an unused output name in AMOS_Admin.")
    script = (ROOT / "GoogleAppsScript.gs").read_text(encoding="utf-8")
    schema = json.loads(script.split("var OPERATIONS_SCHEMA_ = ", 1)[1].split(";", 1)[0])
    wb = load_workbook(source)
    protected = ("Users", "Enquiries", "WorkAssignments", "ProjectTrail", "Notifications", "ProjectTeams")
    original = {name: records(wb[name]) for name in protected}
    users = wb["Users"]
    for cell in users[1]:
        if str(cell.value).strip() == "Phone":
            cell.value = "Phone"
    original["Users"] = records(users)
    for name, headers in schema.items():
        if name in wb:
            if list(next(wb[name].values)) != headers:
                raise ValueError(f"Check existing {name} headers.")
            continue
        sheet = wb.create_sheet(name)
        sheet.append(headers)
        sheet.freeze_panes = "A2"
        sheet.sheet_properties.tabColor = "007D78"
        for cell in sheet[1]:
            cell.fill = PatternFill("solid", fgColor="102D47")
            cell.font = Font(bold=True, color="FFFFFF")
            sheet.column_dimensions[cell.column_letter].width = max(19, len(cell.value) + 6)
        sheet.auto_filter.ref = f"A1:{get_column_letter(len(headers))}1000"

    access = wb["FormAccess"]
    grants = records(access)[1:]
    keys = {(role, form) for role, form, *_ in grants}
    new = [("COO", form, view, edit) for role, form, view, edit, *_ in grants if role == "CTO"]
    new += [(role, "executive", 1, 1) for role in ("CEO", "COO", "CTO")]
    last = max(i for i, row in enumerate(access.values, 1) if row and row[0])
    for grant in new:
        if grant[:2] not in keys:
            keys.add(grant[:2])
            last += 1
            for col, value in enumerate(grant, 1):
                access.cell(last, col, value)

    # An export is not a live session store. Never copy API credentials into a new deployment.
    sessions = wb["Sessions"]
    if sessions.max_row > 1:
        sessions.delete_rows(2, sessions.max_row - 1)
    settings = wb["Settings"]
    keys = {}
    for index, row in enumerate(settings.values, 1):
        if row[0]:
            keys[str(row[0]).strip()] = index
    for key in ("WhatsAppToken", "WhatsAppVerifyToken"):
        if key in keys:
            settings.cell(keys[key], 2).value = None
    if "WhatsAppTemplateDaily" not in keys:
        line = max(keys.values()) + 1
        settings.cell(line, 1, "WhatsAppTemplateDaily")
        settings.cell(line, 3, "Optional approved template name: 1 person, 2 report type, 3 date. Leave blank for email only.")

    wb.save(target)
    check = load_workbook(target, read_only=True)
    for name, before in original.items():
        if records(check[name]) != before:
            raise ValueError(f"{name} changed during export. Do not deploy.")
    assert all(list(next(check[k].values)) == v for k, v in schema.items())
    assert all((r, "executive", 1, 1) in records(check["FormAccess"]) for r in ("CEO", "COO", "CTO"))
    print("Verified", target, {name: len(rows) - 1 for name, rows in original.items()})
    check.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("--name", default="Drone_Project_Operations_2027.xlsx")
    args = parser.parse_args()
    upgrade(args.source, ADMIN / args.name)
