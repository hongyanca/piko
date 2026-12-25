function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function escapeAttr(url: string): string {
  return escapeHtml(url).replace(/"/g, "&quot;");
}

function isEntityParseError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const err = error as { error_code?: number; description?: string };
  return err.error_code === 400 && /can't parse entities|unsupported start tag|unclosed|unexpected end tag|find end of the entity|entity/i.test(err.description ?? "");
}

export { isEntityParseError };

/**
 * Convert standard Markdown to Telegram-safe HTML (`parse_mode: "HTML"`).
 * Protects code blocks and inline code first so their contents are never reformatted.
 */
export function markdownToTelegramHtml(input: string): string {
  const placeholders: string[] = [];
  const stash = (html: string) => {
    const token = `\x00P${placeholders.length}\x00`;
    placeholders.push(html);
    return token;
  };

  // 1. Stash fenced code blocks: ```lang\n...\n```
  let text = input.replace(/```([a-zA-Z0-9_+-]*)\n?([\s\S]*?)```/g, (_m, lang: string, code: string) => {
    const escaped = escapeHtml(code.replace(/\n$/, ""));
    return stash(lang ? `<pre><code class="language-${escapeAttr(lang)}">${escaped}</code></pre>` : `<pre><code>${escaped}</code></pre>`);
  });

  // 2. Stash inline code: `...`
  text = text.replace(/`([^`\n]+)`/g, (_m, code: string) => stash(`<code>${escapeHtml(code)}</code>`));

  // 3. Escape HTML in remaining prose
  text = escapeHtml(text);

  // 4. Stash markdown links [label](url) for safe schemes
  text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+)\)/g, (_m, label: string, url: string) =>
    stash(`<a href="${escapeAttr(url)}">${label}</a>`),
  );

  // 5. Blockquotes (note '>' is already escaped as '&gt;')
  text = text.replace(/(?:^&gt; ?.*(?:\n|$))+/gm, (block) => {
    const inner = block
      .replace(/\n$/, "")
      .split("\n")
      .map((line) => line.replace(/^&gt; ?/, ""))
      .join("\n");
    return `<blockquote>${inner}</blockquote>\n`;
  });

  // 6. Headings -> bold
  text = text.replace(/^#{1,6}\s+(.+)$/gm, "<b>$1</b>");

  // 7. Bold (**...** and __...__), strikethrough (~~...~~), italic (*...*)
  text = text.replace(/\*\*([^\n*][\s\S]*?[^\n*]|[^\n*])\*\*/g, "<b>$1</b>");
  text = text.replace(/__([^\n_][\s\S]*?[^\n_]|[^\n_])__/g, "<b>$1</b>");
  text = text.replace(/~~([^\n~][\s\S]*?[^\n~]|[^\n~])~~/g, "<s>$1</s>");
  text = text.replace(/(^|[^\w*])\*([^\s*](?:[^\n*]*?[^\s*])?)\*(?![\w*])/g, "$1<i>$2</i>");

  // 8. Unordered list bullets
  text = text.replace(/^([ \t]*)[-*] +/gm, "$1• ");

  // 9. Restore stashed HTML tokens (iterate in case links wrapped other tokens)
  text = text.replace(/\x00P(\d+)\x00/g, (_m, idx: string) => placeholders[Number(idx)] ?? "");
  return text;
}
