/** Append text safely, including names supplied by players and zero totals. */
export function element(parent, tag, content, className) {
  const node = (parent.ownerDocument ?? document).createElement(tag);
  if (className) node.className = className;
  if (content != null) node.textContent = content;
  parent.append(node);
  return node;
}
