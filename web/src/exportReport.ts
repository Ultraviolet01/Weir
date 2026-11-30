// Writes the treasury report (report.ts) as an Excel workbook in the browser.
// ExcelJS is loaded only when someone exports, so the dashboard stays light.

import { buildReport, fileName, SECTIONS, unsafeText, type Range } from "./report.ts";
import type { VaultData } from "./types.ts";

const TEAL = "FF0B5C55";
const TINT = "FFDDEDEA";
const WHITE = "FFFFFFFF";
const MONEY = "#,##0.00;[Red]-#,##0.00";

export async function downloadReport(d: VaultData, range: Range): Promise<void> {
  const { default: ExcelJS } = await import("exceljs");
  const now = Math.floor(Date.now() / 1000);
  const wb = new ExcelJS.Workbook();
  wb.creator = "Weir";
  wb.created = new Date(now * 1000);

  for (const s of buildReport(d, now, range)) {
    const ws = wb.addWorksheet(s.name, { views: [{ state: "frozen", ySplit: s.keyValue ? 0 : 1 }] });
    ws.columns = s.columns.map((c) => ({ header: s.keyValue ? undefined : c.header, width: c.width }));

    if (!s.keyValue) {
      const head = ws.getRow(1);
      head.font = { bold: true, color: { argb: WHITE } };
      head.fill = { type: "pattern", pattern: "solid", fgColor: { argb: TEAL } };
      head.alignment = { vertical: "middle" };
      head.height = 22;
      if (s.rows.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: s.columns.length } };
    }

    s.rows.forEach((r, i) => {
      const row = ws.addRow(r);
      row.eachCell((c) => {
        // Text from the chain that looks like a formula stays text.
        if (unsafeText(c.value as string)) c.numFmt = "@";
      });
      if (!s.keyValue && i % 2 === 1) row.eachCell({ includeEmpty: true }, (c) => (c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF6F8F7" } }));
    });

    s.columns.forEach((c, i) => {
      const col = ws.getColumn(i + 1);
      if (c.kind === "money") col.numFmt = MONEY;
      if (c.kind === "money" || c.kind === "count") col.alignment = { horizontal: "right" };
      if (c.kind === "link") {
        col.eachCell((cell, n) => {
          if (n > 1 && typeof cell.value === "string" && cell.value) {
            cell.value = { text: "View ↗", hyperlink: cell.value };
            cell.font = { color: { argb: "FF0563C1" }, underline: true };
          }
        });
      }
    });

    if (s.keyValue) {
      ws.getCell("A1").font = { bold: true, size: 15, color: { argb: TEAL } };
      ws.getRow(1).height = 24;
      s.rows.forEach((r, i) => {
        const n = i + 1;
        if (SECTIONS.includes(String(r[0]))) {
          ws.getRow(n).font = { bold: true, color: { argb: WHITE } };
          ["A", "B"].forEach((col) => (ws.getCell(`${col}${n}`).fill = { type: "pattern", pattern: "solid", fgColor: { argb: TEAL } }));
        } else if (n > 1 && r[0]) {
          ws.getCell(`A${n}`).font = { color: { argb: "FF33505A" } };
          ws.getCell(`B${n}`).fill = { type: "pattern", pattern: "solid", fgColor: { argb: TINT } };
          if (typeof r[1] === "number" && /\(/.test(String(r[0]))) ws.getCell(`B${n}`).numFmt = MONEY;
        }
      });
      ws.getColumn(2).alignment = { horizontal: "right" };
    }
  }

  const buf = await wb.xlsx.writeBuffer();
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  a.download = fileName(d, range);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
