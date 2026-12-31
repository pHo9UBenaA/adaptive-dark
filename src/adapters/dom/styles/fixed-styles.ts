import type { RGB, Tuning } from '../../../domain/palette';
import { fixedColors } from '../../../domain/rendering';
import { rgb } from '../colors';

// Keep element and attribute selectors outside :where() so Chrome can index them.
const layout =
	'div,section,header,footer,form,fieldset,ul,ol,li,dl,dt,dd,tbody,tr,td,p,h1,h2,h3,h4,h5,h6,figure,figcaption,[role=row],[role=cell],[role=gridcell]';
const siteLevel = ':where(:not(:is(article,section,main,aside,nav,[role=article],[role=main]) *))';
const navigation = `nav,aside,header${siteLevel},footer${siteLevel},[role=banner],[role=contentinfo],[role=navigation],[role=complementary]`;
const overlays =
	'dialog,[popover],[role=dialog],[role=alertdialog],[role=menu],[role=listbox],[role=tooltip]';
const fields =
	'input:where(:not([type=image],[type=checkbox],[type=radio],[type=range],[type=color],[type=hidden])),textarea,select,[role=textbox],[role=combobox],[contenteditable=true],[contenteditable=""],[contenteditable=plaintext-only]';
const links = 'a:where([href]),[role=link]';
const buttons = 'button,[role=button]';
// Interaction and ARIA selectors have the same weight. Selection must survive hover.
const actions = `:where(${buttons},input:is([type=submit],[type=reset],[type=button]),${links},summary,[role=tab],[role=option],[role=menuitem],[role=menuitemcheckbox],[role=menuitemradio]):where(:not(:disabled,[aria-disabled=true]))`;
const selected =
	'[aria-selected=true],[aria-pressed=true],[aria-checked=true],[aria-current]:where(:not([aria-current=false],[aria-current=""])),option:checked';

export function fixedPalette(tuning: Tuning) {
	const colors = fixedColors(tuning);
	const { page, surface, text, link, muted, border } = colors;
	const backgrounds = new Set<string>();
	function pair(selector: string, background: RGB, extra = '', ink = text) {
		const fill = rgb(background);
		backgrounds.add(fill);
		return `${selector}{background-color:${fill}!important;color:${rgb(ink)}!important;${extra}}`;
	}
	const edge = `border-color:${rgb(border)}!important`;
	const outline = `outline:0.125rem solid ${rgb(link)}!important`;
	const css = [
		`${layout}{background-color:transparent!important;color:inherit!important}`,
		'html{color-scheme:dark!important}',
		pair('html,body', page, 'background-blend-mode:multiply!important'),
		pair('main,table,[role=main],[role=table]', surface),
		pair(
			'article,[role=article],thead,th,[role=columnheader],[role=rowheader],pre,code,kbd,samp,blockquote',
			colors.container
		),
		pair(navigation, colors.navigation),
		pair(overlays, colors.raised),
		pair(`${buttons},${fields}`, colors.control, edge),
		`hr{${edge}}`,
		`input:where([type=checkbox],[type=radio],[type=range]){accent-color:${rgb(link)}!important}`,
		`${links}{color:${rgb(link)}!important}`,
		`small{color:${rgb(muted)}!important}`,
		pair('mark,::selection', link, '', page),
		`input::placeholder,textarea::placeholder{color:${rgb(muted)}!important;opacity:1!important}`,
		'::marker{color:inherit!important}',
		'dialog:modal::backdrop{background-color:rgb(0 0 0 / 60%)!important}',
		pair(`:hover${actions}`, colors.hover),
		pair(`:active${actions}`, colors.active),
		pair(selected, colors.selected, `${outline};outline-offset:-0.125rem!important`),
		`:disabled,[aria-disabled=true]{color:${rgb(muted)}!important}`,
		`:focus-visible{${outline};outline-offset:0.125rem!important}`,
	].join('');
	return {
		css,
		page,
		surface,
		selected: colors.selected,
		text,
		border,
		backgrounds,
		// Reversed highlight ink is not safe over the other surfaces.
		inks: [text, link, muted].map(rgb),
	};
}
