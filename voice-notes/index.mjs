/**
 * @file index.mjs
 * @description Entry point of the Voice Notes plugin.
 * @license The MIT License (MIT) - [https://github.com/subversivo58/pluggeding-plugins/blob/main/LICENSE]
 * @copyright Copyright (c) 2026 Lauro Moraes - [https://github.com/subversivo58]
 */
const state = {
    granted: [],
    notes: [],
    recording: false,
    seconds: 0,
    timer: null,
    feedback: '',
    isError: false
};

const root = document.createElement('div');
root.className = 'pg-app';

const permsBox = document.createElement('div');
permsBox.className = 'pg-perms';

const recorderBox = document.createElement('div');
recorderBox.className = 'pg-recorder';

const topRow = document.createElement('div');
topRow.className = 'pg-row';
const titleInput = document.createElement('input');
titleInput.type = 'text';
titleInput.className = 'pg-input';
titleInput.placeholder = 'Voice note title...';
const timerEl = document.createElement('div');
timerEl.className = 'pg-timer';
timerEl.textContent = '00:00';
topRow.append(titleInput, timerEl);

const actions = document.createElement('div');
actions.className = 'pg-actions';
const recordBtn = document.createElement('button');
recordBtn.type = 'button';
recordBtn.className = 'pg-btn pg-btn-primary';
recordBtn.textContent = 'Record audio';

const sampleBtn = document.createElement('button');
sampleBtn.type = 'button';
sampleBtn.className = 'pg-btn';
sampleBtn.textContent = 'Record audio de teste';

actions.append(recordBtn, sampleBtn);

const feedbackEl = document.createElement('div');
feedbackEl.className = 'pg-feedback';

recorderBox.append(topRow, actions, feedbackEl);

const listTitle = document.createElement('div');
listTitle.className = 'pg-list-title';
const list = document.createElement('ul');
list.className = 'pg-list';

/**
 * Handles the fmt sec operation.
 * @param {*} sec Input value for sec.
 */
function fmtSec(sec) {
    const m = String(Math.floor(sec / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return `${m}:${s}`;
}

/**
 * Handles the set feedback operation.
 * @param {*} text Input value for text.
 * @param {*} isError Input value for isError.
 */
function setFeedback(text, isError = false) {
    state.feedback = text;
    state.isError = isError;
    feedbackEl.textContent = text;
    feedbackEl.classList.toggle('error', isError);
}

/**
 * Handles the create sample wav data url operation.
 */
function createSampleWavDataUrl() {
    const sampleRate = 8000;
    const durationSec = 1.5;
    const numSamples = Math.floor(sampleRate * durationSec);
    const buffer = new ArrayBuffer(44 + numSamples * 2);
    const view = new DataView(buffer);
    /**
      * Handles the write str operation.
     * @param {*} off Input value for off.
     * @param {*} str Input value for str.
     */
    const writeStr = (off, str) => { for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i)); };

    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + numSamples * 2, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, numSamples * 2, true);

    for (let i = 0; i < numSamples; i++) {
        const t = i / sampleRate;
        const freq = t < 0.5 ? 440 : (t < 1.0 ? 554.37 : 659.25);
        const env = Math.sin(Math.PI * (t / durationSec));
        const sample = Math.sin(2 * Math.PI * freq * t) * 0.25 * env;
        view.setInt16(44 + i * 2, Math.round(sample * 32767), true);
    }

    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return `data:audio/wav;base64,${btoa(binary)}`;
}

/**
 * Handles the save note operation.
 * @param {*} { dataUrl Input value for { dataUrl.
 * @param {*} mimeType Input value for mimeType.
 * @param {*} durationSec } Input value for durationSec }.
 */
async function saveNote({ dataUrl, mimeType, durationSec }) {
    const title = titleInput.value.trim() || `Voice note #${state.notes.length + 1}`;
    const note = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        title,
        createdAt: Date.now(),
        durationSec: durationSec || 1,
        mimeType: mimeType || 'audio/webm',
        dataUrl
    };
    state.notes.unshift(note);
    await window.pluggeding.storage.set('notes', state.notes);
    titleInput.value = '';
    setFeedback('Voice note saved locally in IndexedDB.');
    render();
}

/**
 * Handles the toggle recording operation.
 */
async function toggleRecording() {
    if (!state.recording) {
        try {
            setFeedback('Solicitando microfone...');
            await window.pluggeding.audio.start();
            state.recording = true;
            state.seconds = 0;
            clearInterval(state.timer);
            state.timer = setInterval(() => {
                state.seconds += 1;
                timerEl.textContent = fmtSec(state.seconds);
            }, 1000);
            setFeedback('Recording audio from the microphone...');
            render();
        } catch (error) {
            setFeedback(`Microphone unavailable (${error.message}). Você pode usar "Record audio de teste".`, true);
        }
    } else {
        try {
            clearInterval(state.timer);
            state.recording = false;
            const result = await window.pluggeding.audio.stop();
            await saveNote(result);
        } catch (error) {
            setFeedback(error.message || 'Failed to finish recording.', true);
            render();
        }
    }
}

/**
 * Handles the render operation.
 */
function render() {
    const hasRecord = state.granted.includes('audio:record');
    const hasStorage = state.granted.includes('storage:local');
    const hasDownload = state.granted.includes('audio:download');

    permsBox.replaceChildren();
    const strong = document.createElement('strong');
    strong.textContent = 'Active permissions: ';
    const desc = document.createTextNode(
        `audio:record (${hasRecord ? 'granted' : 'negada'}) · ` +
        `storage:local (${hasStorage ? 'granted' : 'negada'}) · ` +
        `audio:download (${hasDownload ? 'granted' : 'não granted'})`
    );
    permsBox.append(strong, desc);

    recorderBox.classList.toggle('recording', state.recording);
    timerEl.textContent = fmtSec(state.seconds);
    recordBtn.textContent = state.recording ? 'Stop and save' : 'Record audio';
    recordBtn.className = `pg-btn ${state.recording ? 'pg-btn-danger' : 'pg-btn-primary'}`;
    recordBtn.disabled = !hasRecord || !hasStorage;
    sampleBtn.disabled = state.recording || !hasStorage;

    listTitle.textContent = `Saved notes (${state.notes.length})`;

    if (!state.notes.length) {
        const empty = document.createElement('li');
        empty.className = 'pg-empty';
        empty.textContent = 'No voice notes saved yet.';
        list.replaceChildren(empty);
        return;
    }

    list.replaceChildren(...state.notes.map(note => {
        const li = document.createElement('li');
        li.className = 'pg-note';

        const head = document.createElement('div');
        head.className = 'pg-note-head';
        const t = document.createElement('span');
        t.className = 'pg-note-title';
        t.textContent = note.title;
        const meta = document.createElement('span');
        meta.className = 'pg-note-meta';
        const dt = new Date(note.createdAt).toLocaleString('en-US', { dateStyle: 'short', timeStyle: 'short' });
        meta.textContent = `${fmtSec(note.durationSec)} · ${dt}`;
        head.append(t, meta);

        const audio = document.createElement('audio');
        audio.className = 'pg-audio';
        audio.controls = true;
        audio.src = note.dataUrl;

        const rowActions = document.createElement('div');
        rowActions.className = 'pg-note-actions';

        const dlBtn = document.createElement('button');
        dlBtn.type = 'button';
        dlBtn.className = 'pg-btn';
        dlBtn.textContent = hasDownload ? 'Download audio' : 'Download (permission required)';
        dlBtn.title = hasDownload ? 'Download audio file' : 'Optional permission audio:download não foi granted na instalação';
        dlBtn.addEventListener('click', async () => {
            try {
                const ext = (note.mimeType || '').includes('wav') ? 'wav' : 'webm';
                await window.pluggeding.download(`${note.title}.${ext}`, note.dataUrl);
                setFeedback('Download iniciado.');
            } catch (error) {
                setFeedback(error.message, true);
            }
        });

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'pg-btn';
        delBtn.textContent = 'Delete';
        delBtn.addEventListener('click', async () => {
            state.notes = state.notes.filter(n => n.id !== note.id);
            await window.pluggeding.storage.set('notes', state.notes);
            setFeedback('Note deleted.');
            render();
        });

        rowActions.append(dlBtn, delBtn);
        li.append(head, audio, rowActions);
        return li;
    }));
}

recordBtn.addEventListener('click', toggleRecording);
sampleBtn.addEventListener('click', async () => {
    try {
        await saveNote({
            dataUrl: createSampleWavDataUrl(),
            mimeType: 'audio/wav',
            durationSec: 2
        });
    } catch (error) {
        setFeedback(error.message, true);
    }
});

/**
 * Handles the on init operation.
 * @param {*} granted Input value for granted.
 */
async function onInit(granted) {
    state.granted = Array.isArray(granted) ? granted : [];
    render();
    try {
        const saved = await window.pluggeding.storage.get('notes');
        if (Array.isArray(saved)) {
            state.notes = saved;
            render();
        }
    } catch (error) {
        setFeedback(error.message, true);
    }
}

document.addEventListener('pluggeding:init', event => onInit(event.detail?.granted));
if (window.pluggeding?.initialized) onInit(window.pluggeding.granted);

root.append(permsBox, recorderBox, listTitle, list);
document.body.append(root);
render();
