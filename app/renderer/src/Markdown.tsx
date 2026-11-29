import katex from "katex";
import type { ReactNode } from "react";

/**
 * 極簡 Markdown 渲染器 + KaTeX 數學排版：
 * 覆蓋報告的主結構——標題／清單／表格／程式碼圍欄／引用／分隔線／粗體／行內碼。
 *
 * 數學處理（分三層）：
 * 1. `$…$`／`$$…$$`／`\(…\)`／`\[…\]` → KaTeX 真排版（行內／獨立顯示）
 * 2. 行內 `code` 若內容長得像 LaTeX（含 \int、\frac、上下標等）→ 也用 KaTeX 排
 *    （模型常把數學式包在反引號裡——對閱讀型 UI，把「長得像數學的行內碼」排成數學比較好讀）
 * 3. 無語言標籤的圍欄若整塊像單條數學式 → KaTeX display；有語言標籤或長塊一律保持程式碼原樣
 *
 * KaTeX renderToString 預設 trust:false，不會輸出原始 HTML／script（無 XSS 面）；
 * 排版失敗一律退回「LaTeX→Unicode 符號」的降級字串。
 */

const LATEX_MAP: [RegExp, string][] = [
  [/\\text\{([^}]*)\}/g, "$1"],
  [/\\mathrm\{([^}]*)\}/g, "$1"],
  [/\\Rightarrow/g, "⇒"],
  [/\\rightarrow/g, "→"],
  [/\\Leftarrow/g, "⇐"],
  [/\\leftarrow/g, "←"],
  [/\\geq/g, "≥"],
  [/\\leq/g, "≤"],
  [/\\neq/g, "≠"],
  [/\\approx/g, "≈"],
  [/\\times/g, "×"],
  [/\\div/g, "÷"],
  [/\\pm/g, "±"],
  [/\\infty/g, "∞"],
  [/\\sum/g, "Σ"],
  [/\\int/g, "∫"],
  [/\\sqrt\{([^}]*)\}/g, "√($1)"],
  [/\\quad/g, "  "],
  [/\\,/g, " "],
  [/\\;/g, " "],
  [/\\\\/g, " "],
];

function latexToText(raw: string): string {
  let s = raw.replace(/^\$\$/, "").replace(/\$\$$/, "").replace(/^\$/, "").replace(/\$$/, "");
  for (const [re, to] of LATEX_MAP) s = s.replace(re, to);
  return s;
}

/** 長得像 LaTeX 數學的內容偵測（兩層特徵：有名令 or 有上下標語法） */
function looksLikeMath(s: string): boolean {
  if (s.length > 600) return false;
  return (
    /\\(int|oint|sum|prod|lim|frac|dfrac|tfrac|sqrt|quad|qquad|text|mathrm|mathbf|left|right|begin|end|neq|leq|geq|times|cdot|pm|mp|infty|partial|nabla|approx|to|vec|hat|bar|alpha|beta|gamma|delta|theta|lambda|mu|pi|sigma|omega)\b/.test(
      s,
    ) || (/[_^]\{?[^_\s{]+\}?/.test(s) && s.includes("\\"))
  );
}

function katexHtml(tex: string, display: boolean): string | null {
  try {
    return katex.renderToString(tex, {
      displayMode: display,
      throwOnError: false,
      strict: false,
      output: "html",
    });
  } catch {
    return null;
  }
}

/** 數學節點：KaTeX 優先，排版失敗退回 Unicode 降級（皆為唯讀展示） */
function MathNode({ tex, display }: { tex: string; display: boolean }) {
  const html = katexHtml(tex, display);
  if (html !== null) {
    return (
      <span
        className={display ? "md-math-display" : "md-math"}
        // KaTeX 輸出（trust:false 不產生使用者 HTML），這是數學排版的標準接法
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  }
  return <code className="md-math">{latexToText(tex)}</code>;
}

/** 行內碼：像數學就排成數學，否則保持程式碼 */
function CodeOrMath({ content, kb }: { content: string; kb: string }) {
  if (looksLikeMath(content)) return <MathNode tex={content} display={false} />;
  return <code key={kb}>{content}</code>;
}

function inline(text: string, keyBase: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  // 順序：行內碼 → 數學分隔符（$…$／$$…$$／\(…\)）→ 粗體 → 斜體
  const re =
    /(`[^`]+`|\$\$[^$]+\$\$|\$[^$\n]+\$|\\\((?:[^)\\]|\\.)*?\\\)|\[…\]|\\\[(?:[^\]\\]|\\.)*?\\\]|\*\*[^*]+\*\*|\*[^*]+\*)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) nodes.push(text.slice(last, m.index));
    const tok = m[0];
    const kb = `${keyBase}-${i}`;
    if (tok.startsWith("`")) {
      nodes.push(<CodeOrMath key={kb} content={tok.slice(1, -1)} kb={kb} />);
    } else if (tok.startsWith("$$")) {
      nodes.push(<MathNode key={kb} tex={tok.slice(2, -2)} display />);
    } else if (tok.startsWith("\\(")) {
      nodes.push(<MathNode key={kb} tex={tok.slice(2, -2)} display={false} />);
    } else if (tok.startsWith("\\[")) {
      nodes.push(<MathNode key={kb} tex={tok.slice(2, -2)} display />);
    } else if (tok.startsWith("$")) {
      nodes.push(<MathNode key={kb} tex={tok.slice(1, -1)} display={false} />);
    } else if (tok.startsWith("**")) {
      nodes.push(<strong key={kb}>{tok.slice(2, -2)}</strong>);
    } else {
      nodes.push(<em key={kb}>{tok.slice(1, -1)}</em>);
    }
    last = m.index + tok.length;
    i++;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

const BLOCK_START = /^(#{1,4}\s|```|>\s?|\s*[-*]\s|\s*\d+\.\s|\s*\|)/;
const isRowLine = (l: string): boolean => /^\s*\|.+\|\s*$/.test(l);
const isSepLine = (l: string): boolean => /^\s*\|[\s:|-]+\|\s*$/.test(l);
const splitRow = (l: string): string[] =>
  l
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());

export function Markdown({ text }: { text: string }) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let k = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (/^```/.test(line)) {
      const lang = line.slice(3).trim();
      const buf: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]);
      i++; // 跳過收尾圍欄
      const body = buf.join("\n");
      // 無語言標籤＋短＋整塊像數學 → KaTeX display（模型愛用圍欄包數學式）
      if (!lang && buf.length <= 8 && looksLikeMath(body)) {
        blocks.push(<MathNode key={k++} tex={body} display />);
        continue;
      }
      blocks.push(
        <pre key={k++} className="md-code">
          <code data-lang={lang}>{body}</code>
        </pre>,
      );
      continue;
    }

    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    if (h) {
      const lvl = h[1].length;
      const Tag = `h${lvl}` as "h1" | "h2" | "h3" | "h4";
      blocks.push(<Tag key={k++}>{inline(h[2], `h${k}`)}</Tag>);
      i++;
      continue;
    }

    if (/^\s*(---+|\*\*\*+)\s*$/.test(line)) {
      blocks.push(<hr key={k++} />);
      i++;
      continue;
    }

    if (/^>\s?/.test(line)) {
      const buf: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        buf.push(lines[i++].replace(/^>\s?/, ""));
      }
      blocks.push(<blockquote key={k++}>{inline(buf.join(" "), `bq${k}`)}</blockquote>);
      continue;
    }

    // Markdown 表格：列 + 分隔列（|---|）才成立；分隔列缺席則留給段落處理
    if (isRowLine(line) && i + 1 < lines.length && isSepLine(lines[i + 1])) {
      const header = splitRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && isRowLine(lines[i])) rows.push(splitRow(lines[i++]));
      blocks.push(
        <table key={k++} className="md-table">
          <thead>
            <tr>{header.map((c, n) => <th key={n}>{inline(c, `th${k}-${n}`)}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((r, rn) => (
              <tr key={rn}>
                {r.map((c, cn) => <td key={cn}>{inline(c, `td${k}-${rn}-${cn}`)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>,
      );
      continue;
    }

    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        items.push(lines[i++].replace(/^\s*[-*]\s+/, ""));
      }
      blocks.push(
        <ul key={k++}>
          {items.map((it, n) => (
            <li key={n}>{inline(it, `li${k}-${n}`)}</li>
          ))}
        </ul>,
      );
      continue;
    }

    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i++].replace(/^\s*\d+\.\s+/, ""));
      }
      blocks.push(
        <ol key={k++}>
          {items.map((it, n) => (
            <li key={n}>{inline(it, `ol${k}-${n}`)}</li>
          ))}
        </ol>,
      );
      continue;
    }

    if (!line.trim()) {
      i++;
      continue;
    }

    const buf: string[] = [];
    while (i < lines.length && lines[i].trim() && !BLOCK_START.test(lines[i])) {
      buf.push(lines[i++]);
    }
    blocks.push(<p key={k++}>{inline(buf.join("\n"), `p${k}`)}</p>);
  }

  return <div className="md">{blocks}</div>;
}
