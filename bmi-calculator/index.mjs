/**
 * @file index.mjs
 * @description Entry point of the BMI Calculator plugin.
 * @license The MIT License (MIT) - [https://github.com/subversivo58/pluggeding-plugins/blob/main/LICENSE]
 * @copyright Copyright (c) 2026 Lauro Moraes - [https://github.com/subversivo58]
 */
const root = document.createElement('div');
root.className = 'pg-app';

/**
 * Creates a labeled numeric input field with the supplied constraints.
 * @param {string} labelText - Field label.
 * @param {number} defaultVal - Initial field value.
 * @param {number} min - Minimum allowed value.
 * @param {number} max - Maximum allowed value.
 * @param {number} step - Input step size.
 * @returns {{wrap: HTMLDivElement, input: HTMLInputElement}} The field wrapper and numeric input.
 */
function field(labelText, defaultVal, min, max, step) {
    const wrap = document.createElement('div');
    wrap.className = 'pg-field';
    const label = document.createElement('label');
    label.className = 'pg-label';
    label.textContent = labelText;
    const input = document.createElement('input');
    input.type = 'number';
    input.className = 'pg-input';
    input.value = String(defaultVal);
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    wrap.append(label, input);
    return { wrap, input };
}

const weight = field('Weight (kg)', 70, 20, 300, 0.5);
const height = field('Height (cm)', 170, 100, 250, 1);

const result = document.createElement('div');
result.className = 'pg-result';
const valEl = document.createElement('div');
valEl.className = 'pg-value';
const statusEl = document.createElement('div');
statusEl.className = 'pg-status';
const idealEl = document.createElement('div');
idealEl.className = 'pg-ideal';

const scale = document.createElement('div');
scale.className = 'pg-scale';
const segs = ['pg-seg-under', 'pg-seg-normal', 'pg-seg-over', 'pg-seg-obese'].map(cls => {
    const s = document.createElement('div');
    s.className = `pg-seg ${cls}`;
    scale.append(s);
    return s;
});

result.append(valEl, statusEl, scale, idealEl);

/**
 * Maps a body mass index value to its category and display style.
 * @param {number} bmi - Body mass index value.
 * @returns {{label: string, index: number, color: string}} Category label, scale segment index, and display color.
 */
function classify(bmi) {
    if (bmi < 18.5) return { label: 'Underweight', index: 0, color: '#0288d1' };
    if (bmi < 25) return { label: 'Normal weight', index: 1, color: '#01875f' };
    if (bmi < 30) return { label: 'Overweight', index: 2, color: '#ef6c00' };
    return { label: 'Obesity', index: 3, color: '#d32f2f' };
}

/**
 * Validates the inputs, calculates BMI and the healthy weight range, and updates the interface.
 * @returns {void}
 */
function update() {
    const w = Number(weight.input.value);
    const hCm = Number(height.input.value);
    if (!Number.isFinite(w) || !Number.isFinite(hCm) || w <= 0 || hCm <= 0) {
        valEl.textContent = '--';
        statusEl.textContent = 'Enter a valid weight and height.';
        idealEl.textContent = '';
        segs.forEach(s => s.classList.remove('active'));
        return;
    }
    const h = hCm / 100;
    const bmi = w / (h * h);
    const info = classify(bmi);
    const minW = (18.5 * h * h).toFixed(1);
    const maxW = (24.9 * h * h).toFixed(1);
    valEl.textContent = bmi.toFixed(1);
    valEl.style.color = info.color;
    statusEl.textContent = info.label;
    idealEl.textContent = `Healthy weight range for ${hCm} cm: ${minW} kg – ${maxW} kg`;
    segs.forEach((s, i) => s.classList.toggle('active', i === info.index));
}

weight.input.addEventListener('input', update);
height.input.addEventListener('input', update);

root.append(weight.wrap, height.wrap, result);
document.body.append(root);
update();
