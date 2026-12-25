/** Minimal text-only PDF writer for report downloads (no dependency). */
import { download } from "../ui/kit";

export function textPdf(filename: string, title: string, body: string) {
  const clean = (s: string) => s.replace(/₦/g, "NGN ").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/[^\x20-\x7e\n]/g, "?").replace(/[\\()]/g, "\\$&");
  const lines = clean(body).split("\n").flatMap((l) => l.match(/.{1,90}(\s|$)|.{1,90}/g) ?? [""]);
  const pages: string[][] = [];
  for (let i = 0; i < Math.max(1, lines.length); i += 46) pages.push(lines.slice(i, i + 46));
  const objs = ["<< /Type /Catalog /Pages 2 0 R >>", "", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  const kids: string[] = [];
  pages.forEach((p, i) => {
    const stream = `BT /F1 16 Tf 56 790 Td (${i ? "" : clean(title)}) Tj /F1 11 Tf 15 TL 0 -30 Td ${p.map((l) => `(${l}) Tj T*`).join(" ")} ET`;
    const n = objs.length + 1;
    kids.push(`${n} 0 R`);
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${n + 1} 0 R >>`, `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });
  objs[1] = `<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${kids.length} >>`;
  let out = "%PDF-1.4\n";
  const offsets = objs.map((o, i) => { const at = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  download(filename, out, "application/pdf");
}
