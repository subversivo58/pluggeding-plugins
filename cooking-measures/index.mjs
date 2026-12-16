/**
 * @file index.mjs
 * @description Entry point of the Cooking Measures plugin.
 * @license The MIT License (MIT) - [https://github.com/subversivo58/pluggeding-plugins/blob/main/LICENSE]
 * @copyright Copyright (c) 2026 Lauro Moraes - [https://github.com/subversivo58]
 */
const INGREDIENTS = {
    water: { label: 'Water / Milk', density: 1.0 },
    flour: { label: 'Wheat flour', density: 0.53 },
    sugar: { label: 'Granulated sugar', density: 0.85 },
    butter: { label: 'Butter', density: 0.91 },
    rice: { label: 'Uncooked rice', density: 0.82 },
    oil: { label: 'Vegetable oil', density: 0.92 }
};

const UNITS = [
    { id: 'cup', label: 'Cup (240 ml)', ml: 240, weight: false },
    { id: 'tablespoon', label: 'Tablespoon (15 ml)', ml: 15, weight: false },
    { id: 'teaspoon', label: 'Teaspoon (5 ml)', ml: 5, weight: false },
    { id: 'ml', label: 'Milliliters (ml)', ml: 1, weight: false },
    { id: 'g', label: 'Grams (g)', ml: 1, weight: true }
];

const root = document.createElement('div');
root.className = 'pg-app';

const ingWrap = document.createElement('div');
ingWrap.className = 'pg-field';
const ingLabel = document.createElement('label');
ingLabel.className = 'pg-label';
ingLabel.textContent = 'Ingredient';
const ingSelect = document.createElement('select');
ingSelect.className = 'pg-select';
for (const [key, item] of Object.entries(INGREDIENTS)) {
    const opt = document.createElement('option');
    opt.value = key;
    opt.textContent = item.label;
    ingSelect.append(opt);
}
ingWrap.append(ingLabel, ingSelect);

const grid = document.createElement('div');
grid.className = 'pg-grid';

const qtyWrap = document.createElement('div');
const qtyLabel = document.createElement('label');
qtyLabel.className = 'pg-label';
qtyLabel.textContent = 'Quantity';
const qtyInput = document.createElement('input');
qtyInput.type = 'number';
qtyInput.min = '0';
qtyInput.step = '0.25';
qtyInput.value = '1';
qtyInput.className = 'pg-input';
qtyWrap.append(qtyLabel, qtyInput);

const unitWrap = document.createElement('div');
const unitLabel = document.createElement('label');
unitLabel.className = 'pg-label';
unitLabel.textContent = 'Unit';
const unitSelect = document.createElement('select');
unitSelect.className = 'pg-select';
for (const unit of UNITS) {
    const opt = document.createElement('option');
    opt.value = unit.id;
    opt.textContent = unit.label;
    unitSelect.append(opt);
}
unitWrap.append(unitLabel, unitSelect);
grid.append(qtyWrap, unitWrap);

const list = document.createElement('div');
list.className = 'pg-list';

/**
 * Formats a numeric measurement with up to two decimal places.
 * @param {number} value - Measurement value to format.
 * @returns {string} Formatted measurement, or `0` when the value is not finite.
 */
function formatNum(value) {
    return Number.isFinite(value) ? Number(value.toFixed(2)).toString() : '0';
}

/**
 * Converts the selected ingredient quantity into every supported measurement unit.
 * @returns {void}
 */
function update() {
    const amount = Math.max(0, Number(qtyInput.value) || 0);
    const ing = INGREDIENTS[ingSelect.value];
    const sourceUnit = UNITS.find(u => u.id === unitSelect.value);
    const mlTotal = sourceUnit.weight ? amount / ing.density : amount * sourceUnit.ml;

    list.replaceChildren(...UNITS.map(u => {
        const val = u.weight ? mlTotal * ing.density : mlTotal / u.ml;
        const row = document.createElement('div');
        row.className = 'pg-row';
        const left = document.createElement('span');
        left.textContent = u.label;
        const right = document.createElement('strong');
        right.textContent = formatNum(val);
        row.append(left, right);
        return row;
    }));
}

ingSelect.addEventListener('change', update);
unitSelect.addEventListener('change', update);
qtyInput.addEventListener('input', update);

root.append(ingWrap, grid, list);
document.body.append(root);
update();
