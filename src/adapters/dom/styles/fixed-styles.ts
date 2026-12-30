import type { RGB, Tuning } from '../../../domain/palette';
import { fixedColors } from '../../../domain/rendering';
import { rgb } from '../colors';

const layout =
	'div,section,header,footer,form,fieldset,ul,ol,li,dl,dt,dd,tbody,tr,td,p,h1,h2,h3,h4,h5,h6,figure,figcaption,[role=row],[role=cell],[role=gridcell]';
const navigation =
	'nav,aside,:is(header,footer):not(:is(article,section,main,aside,nav,[role=article],[role=main]) *),[role=banner],[role=contentinfo],[role=navigation],[role=complementary]';
const overlays =
	'dialog,[popover],[role=dialog],[role=alertdialog],[role=menu],[role=listbox],[role=tooltip]';
const buttons = 'button,[role=button],input:is([type=submit],[type=reset],[type=button])';
const fields =
	'input:not([type=image],[type=checkbox],[type=radio],[type=range],[type=color],[type=hidden]),textarea,select,[role=textbox],[role=combobox],[contenteditable=true],[contenteditable=""],[contenteditable=plaintext-only]';
const links = 'a[href],[role=link]';
const actions = `:where(${buttons},${links},summary,[role=tab],[role=option],[role=menuitem],[role=menuitemcheckbox],[role=menuitemradio]):where(:not(:disabled,[aria-disabled=true]))`;
const selected =
	'[aria-selected=true],[aria-pressed=true],[aria-checked=true],[aria-current]:not([aria-current=false],[aria-current=""]),option:checked';

export function fixedPalette(tuning: Tuning) {
	const colors = fixedColors(tuning);
	const { page, surface, selected: selection, text, link, muted, border } = colors;
	const backgrounds = new Set<string>();
	function pair(selector: string, background: RGB, ink = text) {
		const fill = rgb(background);
		backgrounds.add(fill);
		return `${selector}{background-color:${fill}!important;color:${rgb(ink)}!important}`;
	}
	// Keep roles at equal specificity so a div can become a control and then a selected control.
	const css = [
		`:where(${layout}){background-color:transparent!important;color:inherit!important}`,
		`:where(html){color-scheme:dark!important}`,
		pair(':where(html,body)', page),
		pair(':where(main,table,[role=main],[role=table])', surface),
		pair(
			':where(article,[role=article],thead,th,[role=columnheader],[role=rowheader],pre,code,kbd,samp,blockquote)',
			colors.container
		),
		pair(`:where(${navigation})`, colors.navigation),
		pair(`:where(${overlays})`, colors.raised),
		pair(`:where(${buttons},${fields})`, colors.control),
		`:where(${buttons},${fields},hr){border-color:${rgb(border)}!important}`,
		`:where(input:is([type=checkbox],[type=radio],[type=range])){accent-color:${rgb(link)}!important}`,
		`:where(${links}){color:${rgb(link)}!important}`,
		`:where(small){color:${rgb(muted)}!important}`,
		pair(':where(mark),::selection', link, page),
		`::placeholder{color:${rgb(muted)}!important;opacity:1!important}`,
		`::marker{color:inherit!important}`,
		`dialog:modal::backdrop{background-color:rgb(0 0 0 / 60%)!important}`,
		pair(`${actions}:where(:hover)`, colors.hover),
		pair(`${actions}:where(:active)`, colors.active),
		pair(`:where(${selected})`, selection),
		`:where(${selected}){outline:0.125rem solid ${rgb(link)}!important;outline-offset:-0.125rem!important}`,
		`:where(:disabled,[aria-disabled=true]){color:${rgb(muted)}!important}`,
		`:where(:focus-visible){outline:0.125rem solid ${rgb(link)}!important;outline-offset:0.125rem!important}`,
	].join('');
	return {
		css,
		page,
		surface,
		selected: selection,
		text,
		border,
		backgrounds,
		// Reversed highlight ink is not safe over the other surfaces.
		inks: [text, link, muted].map(rgb),
	};
}
