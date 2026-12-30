import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseMenu } from './menu-text.ts';

describe('a pasted menu', () => {
  it('reads a dish on each line, with sections, prices and descriptions', () => {
    const text = `
      Pizzas:
      Margherita - tomato, mozzarella - basil  £8.50
      Pepperoni ........ 9
      12" Meat feast 11,95

      Sides
      Chips £2.
    `;
    assert.deepEqual(parseMenu(text), [
      { section: 'Pizzas', name: 'Margherita', description: 'tomato, mozzarella - basil', price: 8.5 },
      { section: 'Pizzas', name: 'Pepperoni', price: 9 },
      { section: 'Pizzas', name: '12" Meat feast', price: 11.95 },
      { section: 'Sides', name: 'Chips', price: 2 },
    ]);
  });

  it('carries on in the section it is given, and never makes a dish without a name', () => {
    assert.deepEqual(parseMenu('Naan 2.20\n£3.00', 'Breads'), [{ section: 'Breads', name: 'Naan', price: 2.2 }]);
    assert.deepEqual(parseMenu('  \n'), []);
  });

  it('keeps a hyphen and a number inside a name', () => {
    assert.deepEqual(parseMenu('Stir-fried beef 6.80\n7 Up 1.20'), [
      { section: 'Menu', name: 'Stir-fried beef', price: 6.8 },
      { section: 'Menu', name: '7 Up', price: 1.2 },
    ]);
  });
});
