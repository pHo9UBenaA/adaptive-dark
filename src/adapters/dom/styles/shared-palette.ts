import type { RGB, Tuning } from '../../../domain/palette';
import { sharedColors } from '../../../domain/rendering';

export function rgb(color: RGB) {
	return `rgb(${color.join(', ')})`;
}

export function sharedPalette(tuning: Tuning, standalone: boolean) {
	const { page, surface, control, raised, selected, text, link, border } = sharedColors(tuning);
	// The fixed sheet must stand on its own. In selector mode, site rules supply the surfaces.
	const priority = standalone ? '!important' : '';
	function pair(selector: string, fill: RGB, end = priority) {
		return `:where(${selector}){background-color:${rgb(fill)}${end};color:${rgb(text)}${end}}`;
	}
	const controls = 'button,input:not([type=image]),textarea,select,[role=button]';
	// A light wrapper behind fixed light ink is unreadable. Let the canvas
	// show through layout boxes instead of painting every nested box opaque.
	const layout =
		':where(div,section,aside,nav,header,footer,form,fieldset,ul,ol,li,dl,dt,dd,table,thead,tbody,tr,td,th,p,h1,h2,h3,h4,h5,h6,pre,code,blockquote,figure,figcaption):where(:not([style]))';
	const css =
		(standalone
			? `${layout}{background-color:transparent!important;color:inherit!important}`
			: '') +
		`:where(html){color-scheme:dark${priority}}` +
		pair('html,body', page) +
		(standalone ? pair('main,article', surface) : '') +
		pair(controls, control) +
		`:where(${controls},hr){border-color:${rgb(border)}${priority}}` +
		pair('dialog,[popover]', raised) +
		pair('button:enabled:hover,[role=button]:hover', raised, '!important') +
		pair(
			'[aria-pressed=true],[aria-selected=true],[aria-current]:not([aria-current=false]),option:checked',
			selected,
			'!important'
		) +
		`:where(a[href]){color:${rgb(link)}${priority}}`;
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
