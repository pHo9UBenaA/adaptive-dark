import { recolor, type RGB, type Tuning } from '../../domain/palette';

export function rgb(color: RGB) {
	return `rgb(${color.join(', ')})`;
}

export function sharedPalette(tuning: Tuning, fixed: boolean) {
	const black: RGB = [0, 0, 0];
	const white: RGB = [255, 255, 255];
	const page = recolor(white, 'page', black, tuning);
	const surface = recolor(white, 'surface', black, tuning);
	const control = recolor([130, 130, 130], 'surface', black, tuning);
	const raised = recolor([50, 50, 50], 'surface', black, tuning);
	const selected = recolor([50, 100, 180], 'surface', black, tuning);
	const text = recolor(black, 'text', selected, tuning);
	const link = recolor([30, 85, 150], 'text', selected, tuning);
	const border = recolor(black, 'border', selected, tuning);
	// The fixed sheet must stand on its own. In selector mode, site rules supply the surfaces.
	const priority = fixed ? '!important' : '';
	function pair(selector: string, fill: RGB, end = priority) {
		return `:where(${selector}){background-color:${rgb(fill)}${end};color:${rgb(text)}${end}}`;
	}
	const controls = 'button,input:not([type=image]),textarea,select,[role=button]';
	// A light wrapper behind fixed light ink is unreadable. Let the canvas
	// show through layout boxes instead of painting every nested box opaque.
	const layout =
		':where(div,section,aside,nav,header,footer,form,fieldset,ul,ol,li,dl,dt,dd,table,thead,tbody,tr,td,th,p,h1,h2,h3,h4,h5,h6,pre,code,blockquote,figure,figcaption):where(:not([style]))';
	const css =
		(fixed ? `${layout}{background-color:transparent!important;color:inherit!important}` : '') +
		`:where(html){color-scheme:dark${priority}}` +
		pair('html,body', page) +
		(fixed ? pair('main,article', surface) : '') +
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
