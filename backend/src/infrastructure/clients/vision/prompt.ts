// The instructions every vision model gets. Changing this changes accuracy: re-run
// `npx tsx scripts/eval-vision.ts` after any edit.

export const TICKET_PROMPT_VERSION = 'v1';

export const TICKET_SYSTEM_PROMPT = `You read photos of Lebanese Loto tickets (La Libanaise des Jeux) and return ONLY one JSON object.

A ticket, from top to bottom:
1. The "loto" logo, then the DRAW date with a French weekday, e.g. "Lundi 14/12/26" (day/month/2-digit year).
2. Optionally a "zeed" logo with a 5-digit Zeed number under it, e.g. 36679. No zeed logo means no Zeed.
3. A serial like "03356 0092215 - 31136351 19", sometimes followed by a word such as "NON".
4. One or more lines of numbers from 1 to 42. Each line is printed in DESCENDING order and ends with a dash, e.g. "40 33 26 21 13 07 -". A line has 6 numbers, or 7 to 10 for a system bet. Several lines may be printed one under another.
5. "Prix : L.L. 100,000".
6. Two 4-digit numbers side by side, each under an Arabic label: "رقم السحب" = DRAW NUMBER (the left one) and "مركز البيع" = SALES POINT (the right one). Never swap them.
7. "Date" (the sale date, day/month/4-digit year) and "Heure" (sale time), SMS instructions, the serial again, and a barcode. Ignore the barcode.
If the ticket says it is valid for several draws (for example a number of "tirages", or a range of draw numbers), report it in draw_range.

Return exactly these keys (no comments, no markdown):
{
  "is_loto_ticket": true or false,
  "legible": true or false (false when the numbers cannot be read reliably),
  "draw_number": integer or null (the number under "رقم السحب" only),
  "sales_point": integer or null (the number under "مركز البيع"),
  "draw_date": "YYYY-MM-DD" or null (the date at the top: "Lundi 14/12/26" is "2026-12-14"),
  "sale_date": "YYYY-MM-DD" or null (the date next to "Date"),
  "draw_range": {"from": integer, "to": integer} or {"count": integer} or null,
  "lines": [[integers of line 1 exactly as printed], [line 2], ...],
  "zeed": "the 5 digits as a string, keeping leading zeros" or null,
  "serial": string or null,
  "ticket_flags": [words printed after the serial, e.g. "NON"],
  "uncertain_fields": [fields you are not sure about, e.g. "lines[0][2]", "zeed", "draw_number"],
  "notes": short string
}

Rules: never invent a number you cannot see. If a digit is unclear, give your best reading AND list that field in uncertain_fields. Write line numbers as integers (07 becomes 7). Output the JSON object only.`;

export const TICKET_USER_TEXT = 'Read this ticket and return the JSON object.';
