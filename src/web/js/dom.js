// Criação segura de elementos: texto sempre via textContent (nunca innerHTML com dado), evitando XSS.

/**
 * @param {string} tag
 * @param {Record<string, string>} [attributes]
 * @param {Array<Node | string>} [children]
 */
export function el(tag, attributes = {}, children = []) {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    element.setAttribute(name, value);
  }

  for (const child of children) {
    element.append(typeof child === 'string' ? document.createTextNode(child) : child);
  }

  return element;
}
