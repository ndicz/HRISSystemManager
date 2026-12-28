// Text with its web addresses clickable (keterangan often holds a Tokopedia
// link). Only http(s) links are made; long ones are shortened on screen.
const URL_RE = /((?:https?:\/\/|www\.)[^\s<>"]+|(?:[a-z0-9-]+\.)+(?:com|id|link|net|shop)\/[^\s<>"]+)/gi;

export function Linkify({ text }: { text: string }) {
  return (
    <>
      {text.split(URL_RE).map((part, i) => {
        if (i % 2 === 0) return part;
        const url = part.replace(/[.,;:!?)]+$/, "");
        const short = url.replace(/^https?:\/\//i, "").replace(/^www\./i, "");
        return (
          <span key={i}>
            <a href={/^https?:\/\//i.test(url) ? url : `https://${url}`} target="_blank" rel="noopener noreferrer" title={url} style={{ textDecoration: "underline" }}>
              {short.length > 48 ? `${short.slice(0, 47)}…` : short}
            </a>
            {part.slice(url.length)}
          </span>
        );
      })}
    </>
  );
}
