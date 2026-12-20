// ATASO BOOK INDUSTRIES - Excel (.xls SpreadsheetML) Exporter
import { escapeHtml } from './format.js';

export function exportToExcel({ filename, sheetName = 'Report', columns, rows }) {
  const xmlHeader = `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Worksheet ss:Name="${escapeHtml(sheetName.slice(0, 31))}">
  <Table>`;

  const headerRow = `<Row>${columns
    .map((c) => `<Cell><Data ss:Type="String">${escapeHtml(c.label)}</Data></Cell>`)
    .join('')}</Row>`;

  const dataRows = rows
    .map((r) => {
      const cells = columns
        .map((c) => {
          const raw = c.exportValue ? c.exportValue(r) : r[c.key];
          const isNum = c.type === 'number' && raw !== null && raw !== undefined && !Number.isNaN(Number(raw));
          const type = isNum ? 'Number' : 'String';
          const val = isNum ? Number(raw) : escapeHtml(raw ?? '');
          return `<Cell><Data ss:Type="${type}">${val}</Data></Cell>`;
        })
        .join('');
      return `<Row>${cells}</Row>`;
    })
    .join('');

  const xmlFooter = `  </Table>
 </Worksheet>
</Workbook>`;

  const blob = new Blob([xmlHeader + headerRow + dataRows + xmlFooter], {
    type: 'application/vnd.ms-excel;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.xls') ? filename : `${filename}.xls`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
