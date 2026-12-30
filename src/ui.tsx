import { render } from 'preact';
import { useState } from 'preact/hooks';

import { allSites, globalKey, loadSettings } from './adapters/chrome/settings';
import { modes } from './domain/access';
import {
	colorStrategies,
	ranges,
	readSettings,
	sitePattern,
	sliders,
	type Settings,
} from './domain/settings';

import './ui.css';

const text = (key: string) => chrome.i18n.getMessage(key);

type Controls = { storageKey: string; initial: Settings; allowed: boolean; everywhere: boolean };

function Preferences({ storageKey, initial, allowed, everywhere }: Controls) {
	const global = storageKey === globalKey;
	const [draft, setDraft] = useState(initial);
	const [granted, setGranted] = useState(allowed);
	const [status, setStatus] = useState('');
	const [busy, setBusy] = useState(false);

	async function run(action: () => Promise<string>) {
		if (busy) return;
		setBusy(true);
		try {
			setStatus(await action());
		} catch {
			setStatus('failed');
		} finally {
			setBusy(false);
		}
	}

	async function access() {
		const permission = { origins: global ? allSites : [storageKey] };
		if (granted) await chrome.permissions.remove(permission);
		else await chrome.permissions.request(permission);
		const active = await chrome.permissions.contains(permission);
		setGranted(active);
		return active ? 'allowed' : 'denied';
	}

	async function save() {
		await chrome.storage.local.set({ [storageKey]: draft });
		return 'saved';
	}

	async function reset() {
		await chrome.storage.local.remove(storageKey);
		setDraft(await loadSettings(storageKey));
		return 'saved';
	}

	return (
		<>
			<section>
				<h2>{global ? text('access') : storageKey.slice(0, -2)}</h2>
				{global && <p>{text('intro')}</p>}
				{!global && everywhere ? (
					<p>{text('broad')}</p>
				) : (
					<button type='button' disabled={busy} onClick={() => void run(access)}>
						{text(granted ? 'remove' : global ? 'all' : 'site')}
					</button>
				)}
				{global && !granted && (
					<details>
						<summary>{text('individual')}</summary>
						<p>{text('steps')}</p>
					</details>
				)}
			</section>
			<fieldset aria-label={text('mode')} disabled={busy} onInput={() => setStatus('')}>
				<label>
					{text('mode')}
					<select
						name='mode'
						value={draft.mode}
						onChange={(event) =>
							setDraft(readSettings({ ...draft, mode: event.currentTarget.value }))
						}
					>
						{modes.map((mode) => (
							<option key={mode} value={mode}>
								{text(mode)}
							</option>
						))}
					</select>
				</label>
				<label>
					{text('colorStrategy')}
					<select
						name='colorStrategy'
						value={draft.colorStrategy}
						onChange={(event) =>
							setDraft(
								readSettings({ ...draft, colorStrategy: event.currentTarget.value })
							)
						}
					>
						{colorStrategies.map((strategy) => (
							<option key={strategy} value={strategy}>
								{text(strategy)}
							</option>
						))}
					</select>
				</label>
				{sliders.map((key) => (
					<label key={key}>
						<span>
							{text(key)} · {draft[key]}
						</span>
						<input
							type='range'
							min={ranges[key][0]}
							max={ranges[key][1]}
							value={draft[key]}
							onInput={(event) =>
								setDraft({ ...draft, [key]: event.currentTarget.valueAsNumber })
							}
						/>
					</label>
				))}
				<label class='check'>
					<input
						type='checkbox'
						checked={draft.oled}
						onChange={(event) =>
							setDraft({ ...draft, oled: event.currentTarget.checked })
						}
					/>
					{text('oled')}
				</label>
				<div class='corrections'>
					<label class='check'>
						<input
							type='checkbox'
							name='additionalCorrections'
							aria-describedby='correction-cost'
							checked={draft.additionalCorrections}
							onChange={(event) =>
								setDraft({
									...draft,
									additionalCorrections: event.currentTarget.checked,
								})
							}
						/>
						{text('additionalCorrections')}
					</label>
					<small id='correction-cost'>{text('correctionCost')}</small>
				</div>
				<div class='actions'>
					<button class='save' type='button' onClick={() => void run(save)}>
						{text('save')}
					</button>
					<button type='button' onClick={() => void run(reset)}>
						{text(global ? 'reset' : 'inherit')}
					</button>
				</div>
			</fieldset>
			<span role='status'>{status && text(status)}</span>
		</>
	);
}

async function mount() {
	document.documentElement.lang = chrome.i18n.getUILanguage();
	const popup = location.pathname === '/popup.html';
	document.body.classList.toggle('popup', popup);
	const tab = popup
		? (await chrome.tabs.query({ active: true, currentWindow: true }))[0]
		: undefined;
	const key = popup ? sitePattern(tab?.url ?? '') : globalKey;
	const everywhere = await chrome.permissions.contains({ origins: allSites });
	const allowed =
		key && popup ? await chrome.permissions.contains({ origins: [key] }) : everywhere;
	const initial = key ? await loadSettings(key) : undefined;

	render(
		<main>
			<header>
				<h1>
					<img alt='' width='48' height='48' src='icons/48.png' />
					Adaptive Dark
				</h1>
				{popup && (
					<button type='button' onClick={() => void chrome.runtime.openOptionsPage()}>
						{text('settings')}
					</button>
				)}
			</header>
			{key && initial ? (
				<Preferences
					storageKey={key}
					initial={initial}
					allowed={allowed}
					everywhere={everywhere}
				/>
			) : (
				<p>{text('unsupported')}</p>
			)}
		</main>,
		document.body
	);
}

window.addEventListener('pageshow', () => {
	void mount().catch(() => {
		document.body.textContent = text('failed');
	});
});
