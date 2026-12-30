/** A menu typed or pasted as text, for our team to enter many dishes at once (admin, done-for-you setup). */

export interface MenuLine {
  section: string;
  name: string;
  description?: string;
  price: number;
}

// The price at the end, with or without a pound sign, dots leading up to it, or a stray full stop after it
const PRICED = /^(.*?)[\s.…]*(?:£\s*|\s)(\d{1,4}(?:[.,]\d{1,2})?)\s*\.?$/;

/**
 * One dish on each line with its price at the end, and what it is after a dash: "Margherita - tomato, mozzarella 8.50".
 * A line without a price starts a new section.
 */
export function parseMenu(text: string, section = 'Menu'): MenuLine[] {
  const dishes: MenuLine[] = [];
  let current = section;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\s+/g, ' ').trim();
    if (!line) continue;
    const match = PRICED.exec(line);
    if (!match || !match[1].trim()) {
      current = line.replace(/:$/, '').slice(0, 60);
      continue;
    }
    const [name, ...about] = match[1].trim().split(/\s+[-–—]\s+/);
    const description = about.join(' - ').trim();
    dishes.push({ section: current, name: name.trim().slice(0, 120), ...(description ? { description: description.slice(0, 400) } : {}), price: Number(match[2].replace(',', '.')) });
  }
  return dishes;
}
