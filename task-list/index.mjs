/**
 * @file index.mjs
 * @description Entry point of the Task List plugin.
 * @license The MIT License (MIT) - [https://github.com/subversivo58/pluggeding-plugins/blob/main/LICENSE]
 * @copyright Copyright (c) 2026 Lauro Moraes - [https://github.com/subversivo58]
 */
const state = {
    filter: 'all',
    nextId: 3,
    tasks: [
        { id: 1, text: 'Test installation in the Pluggeding store', done: true },
        { id: 2, text: 'Add new tasks here', done: false }
    ]
};

const root = document.createElement('div');
root.className = 'pg-app';

const form = document.createElement('div');
form.className = 'pg-form';
const input = document.createElement('input');
input.type = 'text';
input.className = 'pg-input';
input.placeholder = 'New task...';
const addBtn = document.createElement('button');
addBtn.type = 'button';
addBtn.className = 'pg-btn pg-btn-primary';
addBtn.textContent = 'Add';
form.append(input, addBtn);

const filters = document.createElement('div');
filters.className = 'pg-filters';
const filterBtns = [['all', 'Todas'], ['pending', 'Pendentes'], ['done', 'Feitas']].map(([id, label]) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pg-filter';
    btn.textContent = label;
    btn.addEventListener('click', () => { state.filter = id; render(); });
    filters.append(btn);
    return { id, btn };
});

const list = document.createElement('ul');
list.className = 'pg-list';

const footer = document.createElement('div');
footer.className = 'pg-footer';
const countEl = document.createElement('span');
const clearBtn = document.createElement('button');
clearBtn.type = 'button';
clearBtn.className = 'pg-btn';
clearBtn.textContent = 'Clear completed';
clearBtn.addEventListener('click', () => {
    state.tasks = state.tasks.filter(t => !t.done);
    render();
});
footer.append(countEl, clearBtn);

/**
 * Handles the add task operation.
 */
function addTask() {
    const text = input.value.trim();
    if (!text) {
        input.focus();
        return;
    }
    state.tasks.unshift({ id: state.nextId++, text, done: false });
    input.value = '';
    if (state.filter === 'done') state.filter = 'all';
    render();
    input.focus();
}

addBtn.addEventListener('click', addTask);
input.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
        e.preventDefault();
        addTask();
    }
});

/**
 * Handles the render operation.
 */
function render() {
    filterBtns.forEach(({ id, btn }) => btn.classList.toggle('active', id === state.filter));
    const shown = state.tasks.filter(t => {
        if (state.filter === 'pending') return !t.done;
        if (state.filter === 'done') return t.done;
        return true;
    });

    if (!shown.length) {
        const empty = document.createElement('li');
        empty.className = 'pg-empty';
        empty.textContent = 'No tasks in this list.';
        list.replaceChildren(empty);
    } else {
        list.replaceChildren(...shown.map(task => {
            const li = document.createElement('li');
            li.className = `pg-item ${task.done ? 'done' : ''}`.trim();
            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.checked = task.done;
            cb.addEventListener('change', () => { task.done = cb.checked; render(); });
            const span = document.createElement('span');
            span.className = 'pg-item-text';
            span.textContent = task.text;
            const del = document.createElement('button');
            del.type = 'button';
            del.className = 'pg-del';
            del.setAttribute('aria-label', 'Delete task');
            del.textContent = '×';
            del.addEventListener('click', () => {
                state.tasks = state.tasks.filter(t => t.id !== task.id);
                render();
            });
            li.append(cb, span, del);
            return li;
        }));
    }

    const pending = state.tasks.filter(t => !t.done).length;
    countEl.textContent = `${pending} ${pending === 1 ? 'pendente' : 'pendentes'}`;
    clearBtn.disabled = !state.tasks.some(t => t.done);
}

root.append(form, filters, list, footer);
document.body.append(root);
render();
