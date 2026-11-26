// Pure email rendering (no secrets, no DB) so the composer can preview in the
// browser with exactly the same output the server sends.

export type MergeContact = { first_name: string; last_name: string; email: string };

export const MERGE_TAGS = ["{{first_name}}", "{{last_name}}", "{{email}}"];

export function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
}

export function merge(text: string, c: MergeContact) {
  return text
    .replace(/\{\{\s*first_name\s*\}\}/g, c.first_name || "there")
    .replace(/\{\{\s*last_name\s*\}\}/g, c.last_name)
    .replace(/\{\{\s*email\s*\}\}/g, c.email);
}

const LINK = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<]+[^\s<.,;:!?)])/g;

/**
 * Light formatting: blank line = new paragraph, **bold**, [text](https://…) and bare URLs.
 * `linkHref` lets the server swap in click-tracking URLs.
 */
export function bodyToHtml(text: string, linkHref: (url: string) => string = (u) => u) {
  return text
    .trim()
    .split(/\n{2,}/)
    .map((para) => {
      let out = "";
      let last = 0;
      for (const m of para.matchAll(LINK)) {
        out += inline(para.slice(last, m.index));
        const url = m[2] ?? m[3];
        const label = m[1] ?? m[3];
        out += `<a href="${escapeHtml(linkHref(url))}" style="color:#2f5d50">${inline(label)}</a>`;
        last = m.index! + m[0].length;
      }
      out += inline(para.slice(last));
      return `<p style="margin:0 0 16px">${out}</p>`;
    })
    .join("");
}

function inline(s: string) {
  return escapeHtml(s)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\n/g, "<br>");
}

export function bodyToText(text: string) {
  return text.trim().replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, "$1 ($2)").replace(/\*\*(.+?)\*\*/g, "$1");
}

export type Footer = { businessName: string; address: string; unsubscribeUrl: string };

export function wrapHtml(inner: string, f: Footer, pixelUrl?: string) {
  return `<!doctype html><html><body style="margin:0;background:#f4f1ea;padding:24px 12px;font-family:Georgia,'Times New Roman',serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px">
<tr><td style="padding:32px 32px 16px;font-size:16px;line-height:1.6;color:#1c1b19">${inner}</td></tr>
<tr><td style="padding:16px 32px 28px;border-top:1px solid #eee;font-family:Arial,sans-serif;font-size:12px;line-height:1.5;color:#8a877f">
${escapeHtml(f.businessName)}${f.address ? ` · ${escapeHtml(f.address)}` : ""}<br>
You're receiving this because you signed up. <a href="${escapeHtml(f.unsubscribeUrl)}" style="color:#8a877f">Unsubscribe</a>
</td></tr></table></td></tr></table>${pixelUrl ? `<img src="${escapeHtml(pixelUrl)}" width="1" height="1" alt="" style="display:block">` : ""}
</body></html>`;
}

export function footerText(f: Footer) {
  return `\n\n--\n${f.businessName}${f.address ? `, ${f.address}` : ""}\nUnsubscribe: ${f.unsubscribeUrl}`;
}
