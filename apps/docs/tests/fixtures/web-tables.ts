/** Clipboard HTML of tables as the usual sources write it, shortened to what matters. */

/** Word leaves out the side a cell shares with the one before it. */
export const WORD_TABLE = `<html><head><style><!--table.MsoNormalTable {mso-style-name:"x"; mso-padding-alt:0cm 5.4pt 0cm 5.4pt;}--></style></head><body>
<table class=MsoTableGrid border=1 cellspacing=0 cellpadding=0 style='border-collapse:collapse;border:none;mso-border-alt:solid windowtext .5pt'>
<tr style='mso-yfti-irow:0'><td width=120 valign=top style='width:90.0pt;border:solid windowtext 1.0pt;mso-border-alt:solid windowtext .5pt;padding:0cm 5.4pt 0cm 5.4pt'><p>a</p></td>
<td width=360 valign=top style='width:270.0pt;border:solid windowtext 1.0pt;border-left:none;padding:0cm 5.4pt 0cm 5.4pt'><p>b</p></td></tr>
<tr><td width=120 valign=top style='width:90.0pt;border:solid windowtext 1.0pt;border-top:none;padding:0cm 5.4pt 0cm 5.4pt'><p>c</p></td>
<td width=360 valign=top style='width:270.0pt;border-top:none;border-left:none;border-bottom:solid windowtext 1.0pt;border-right:solid windowtext 1.0pt;padding:0cm 5.4pt 0cm 5.4pt'><p>d</p></td></tr></table></body></html>`

/** Excel keeps the look of the cells in classes of a style block. */
export const EXCEL_TABLE = `<html xmlns:x="urn:schemas-microsoft-com:office:excel"><head><style>
<!--table
	{mso-displayed-decimal-separator:"\\.";}
@page
	{margin:.75in .7in .75in .7in;}
td
	{padding-top:1px;
	padding-right:1px;
	padding-left:1px;
	mso-ignore:padding;
	border:none;}
.xl65
	{border:.5pt solid windowtext; /* a } in a comment */
	mso-number-format:General;}
--></style></head><body><table border=0 cellpadding=0 cellspacing=0 width=160 style='border-collapse:collapse;width:120pt'>
<!--StartFragment--><col width=96 style='width:72pt'><col width=64 style='width:48pt'>
<tr height=22><td height=22 class=xl65 width=96>a</td><td class=xl65 width=64 style='border-left:none'>b</td></tr>
<tr height=22><td height=22>c</td><td>d</td></tr><!--EndFragment--></table></body></html>`

export const SHEETS_TABLE = `<google-sheets-html-origin><table xmlns="http://www.w3.org/1999/xhtml" cellspacing="0" cellpadding="0" dir="ltr" border="1" style="table-layout:fixed;font-size:10pt;font-family:Arial;width:0px;border-collapse:collapse;border:none">
<colgroup><col width="100"/><col width="200"/></colgroup><tbody>
<tr style="height:21px;"><td style="overflow:hidden;padding:2px 3px 2px 3px;vertical-align:bottom;">a</td><td style="overflow:hidden;padding:2px 3px 2px 3px;vertical-align:bottom;">b</td></tr>
<tr style="height:21px;"><td style="overflow:hidden;padding:2px 3px 2px 3px;vertical-align:bottom;">c</td><td style="overflow:hidden;padding:2px 3px 2px 3px;vertical-align:bottom;">d</td></tr></tbody></table></google-sheets-html-origin>`

const DOCS_TD =
  'border-left:solid #000000 1pt;border-right:solid #000000 1pt;border-bottom:solid #000000 1pt;border-top:solid #000000 1pt;vertical-align:top;padding:5pt 5pt 5pt 5pt;overflow:hidden;overflow-wrap:break-word;'
export const GOOGLE_DOCS_TABLE = `<b style="font-weight:normal;" id="docs-internal-guid-1"><div dir="ltr" style="margin-left:0pt;" align="left"><table style="border:none;border-collapse:collapse;table-layout:fixed;width:468pt"><colgroup><col /><col /></colgroup><tbody>
<tr style="height:0pt"><td style="${DOCS_TD}"><p dir="ltr">a</p></td><td style="${DOCS_TD}"><p dir="ltr">b</p></td></tr></tbody></table></div></b>`

const hangulTd = (width: number, top: string, bottom: string, left: string, right: string) =>
  `<td valign="middle" style='width:${width}px;height:27px;border-left:solid #000000 ${left};border-right:solid #000000 ${right};border-top:solid #000000 ${top};border-bottom:solid #000000 ${bottom};padding:1.4pt 5.1pt 1.4pt 5.1pt'>`
export const HANGUL_TABLE = `<TABLE border="1" cellspacing="0" cellpadding="0" style='border-collapse:collapse;border:none;'>
<TR>${hangulTd(120, '1.1pt', '0.4pt', '0.4pt', '0.4pt')}<P>a</P></TD>${hangulTd(180, '1.1pt', '0.4pt', '0.4pt', '0.4pt')}<P>b</P></TD></TR>
<TR>${hangulTd(120, '0.4pt', '1.1pt', '0.4pt', '0.4pt')}<P>c</P></TD>${hangulTd(180, '0.4pt', '1.1pt', '0.4pt', '0.4pt')}<P>d</P></TD></TR></TABLE>`

const SITE_CELL = 'border: 1px solid rgb(162, 169, 177); padding: 0.2em 0.4em;'
export const SITE_TABLE = `<meta charset='utf-8'><table class="wikitable" style="font-size: 14px; border-collapse: collapse; border: 1px solid rgb(162, 169, 177); width: 400px;"><tbody>
<tr><th style="${SITE_CELL} width: 25%;">a</th><th style="${SITE_CELL} width: 75%;">b</th></tr>
<tr><td style="${SITE_CELL}">c</td><td style="${SITE_CELL}">d</td></tr></tbody></table>`

/** Lines on the rows only, the look most sites use today. */
export const RULED_SITE_TABLE = `<table style="border-collapse: collapse; width: 100%;"><thead style="border-bottom: 2px solid #222;">
<tr><th>a</th><th>b</th></tr></thead><tbody>
<tr style="border-bottom: 1px solid rgb(224, 224, 224);"><td>c</td><td>d</td></tr>
<tr style="border-bottom: 1px solid rgb(224, 224, 224);"><td>e</td><td>f</td></tr></tbody></table>`
