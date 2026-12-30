import type { RGB, Tuning } from '../../../domain/palette';
import { sharedColors } from '../../../domain/rendering';
import { rgb } from '../colors';
import { fixedPalette } from './fixed-styles';

export function sharedPalette(tuning: Tuning, standalone: boolean) {
	if (standalone) return fixedPalette(tuning);
	const { page, surface, control, raised, selected, text, link, border } = sharedColors(tuning);
	// In selector mode, leave ordinary surfaces open to the compiled site rules.
	function pair(selector: string, fill: RGB, end = '') {
		return `:where(${selector}){background-color:${rgb(fill)}${end};color:${rgb(text)}${end}}`;
	}
	const controls = 'button,input:not([type=image]),textarea,select,[role=button]';
	const css =
		`:where(html){color-scheme:dark}` +
		pair('html,body', page) +
		pair(controls, control) +
		`:where(${controls},hr){border-color:${rgb(border)}}` +
		pair('dialog,[popover]', raised) +
		pair('button:enabled:hover,[role=button]:hover', raised, '!important') +
		pair(
			'[aria-pressed=true],[aria-selected=true],[aria-current]:not([aria-current=false]),option:checked',
			selected,
			'!important'
		) +
		`:where(a[href]){color:${rgb(link)}}`;
	return {
		css,
		page,
		surface,
		selected,
		text,
		border,
		backgrounds: [page, surface, control, raised, selected].map(rgb),
		inks: [rgb(text), rgb(link)],
	};
}
