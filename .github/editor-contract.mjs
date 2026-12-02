
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const BASE = process.env.WP_BASE_URL || 'http://localhost:9400';
const USER = 'admin';
const PASS = 'password';

const PROFILE = mkdtempSync( join( tmpdir(), 'rpe-editor-contract-' ) );

const EMBEDS = [
	{ slug: 'mouse-test', title: 'Mouse Test', category: 'mouse', width: 640, height: 480 },
	{
		slug: 'cps-test',
		title: 'CPS Test',
		category: 'mouse',
		preset: 'duration',
		width: 640,
		height: 480,
		modes: [
			{ value: 1, label: 'CPS Test 1 Second', link: '/mouse/tests/cps-test-1-second/?ref=embed' },
			{ value: 30, label: 'CPS Test 30 Seconds', link: '/mouse/tests/cps-test-30-seconds/?ref=embed' },
		],
	},
	{ slug: 'key-test', title: 'Keyboard Test', category: 'keyboard', width: 640, height: 480 },
	{ slug: 'sens-converter', title: 'Sensitivity Converter', category: 'mouse', preset: 'pair', width: 640, height: 480 },
];
const GAMES = [
	{ slug: 'csgo', name: 'CS:GO' },
	{ slug: 'valorant', name: 'Valorant' },
];

const CHROME =
	process.env.CHROME_BIN ||
	[
		'/usr/bin/google-chrome',
		'/usr/bin/chromium-browser',
		'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
	].find( existsSync );

let passed = 0;
let failed = 0;

function ok( cond, name, detail = '' ) {
	if ( cond ) {
		passed++;
		console.log( `ok   - ${ name }` );
	} else {
		failed++;
		console.log( `FAIL - ${ name }` );
		if ( detail ) {
			console.log( `       got: ${ detail }` );
		}
	}
}

class Cdp {
	constructor( ws ) {
		this.ws = ws;
		this.id = 0;
		this.pending = new Map();
		this.listeners = new Map();
		ws.addEventListener( 'message', ( e ) => {
			const msg = JSON.parse( e.data );
			if ( msg.id && this.pending.has( msg.id ) ) {
				const { resolve, reject } = this.pending.get( msg.id );
				this.pending.delete( msg.id );
				msg.error ? reject( new Error( JSON.stringify( msg.error ) ) ) : resolve( msg.result );
			} else if ( msg.method ) {
				( this.listeners.get( msg.method ) || [] ).forEach( ( fn ) => fn( msg.params ) );
			}
		} );
	}

	send( method, params = {} ) {
		const id = ++this.id;
		this.ws.send( JSON.stringify( { id, method, params } ) );
		return new Promise( ( resolve, reject ) => this.pending.set( id, { resolve, reject } ) );
	}

	on( method, fn ) {
		this.listeners.set( method, ( this.listeners.get( method ) || [] ).concat( fn ) );
	}

	async eval( expression ) {
		const r = await this.send( 'Runtime.evaluate', {
			expression: `(async () => { ${ expression } })()`,
			awaitPromise: true,
			returnByValue: true,
		} );
		if ( r.exceptionDetails ) {
			throw new Error( r.exceptionDetails.exception?.description || 'page exception' );
		}
		return r.result.value;
	}

	async until( expression, what, ms = 30000 ) {
		const deadline = Date.now() + ms;
		for (;;) {
			try {
				if ( await this.eval( `try { return !! ( ${ expression } ); } catch ( e ) { return false; }` ) ) {
					return;
				}
			} catch {
			}
			if ( Date.now() > deadline ) {
				throw new Error( `timed out waiting for ${ what }` );
			}
			await sleep( 200 );
		}
	}

	async key( key, code, keyCode ) {
		for ( const type of [ 'keyDown', 'keyUp' ] ) {
			await this.send( 'Input.dispatchKeyEvent', {
				type,
				key,
				code,
				windowsVirtualKeyCode: keyCode,
				nativeVirtualKeyCode: keyCode,
			} );
		}
		await sleep( 120 );
	}

	async click( selector ) {
		const box = await this.eval( `
			const el = document.querySelector( ${ JSON.stringify( selector ) } );
			if ( ! el ) { return null; }
			const r = el.getBoundingClientRect();
			return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
		` );
		if ( ! box ) {
			throw new Error( `no element to click: ${ selector }` );
		}
		for ( const type of [ 'mousePressed', 'mouseReleased' ] ) {
			await this.send( 'Input.dispatchMouseEvent', {
				type,
				x: box.x,
				y: box.y,
				button: 'left',
				clickCount: 1,
			} );
		}
		await sleep( 400 );
	}
}

async function main() {
	if ( ! CHROME ) {
		console.log( 'FAIL - no Chrome binary found (set CHROME_BIN)' );
		process.exit( 1 );
	}

	const watchdog = setTimeout( () => {
		console.log( 'FAIL - harness timed out' );
		console.log( `\n${ passed } passed, ${ failed + 1 } failed` );
		process.exit( 1 );
	}, 240000 );
	watchdog.unref();

	const chrome = spawn(
		CHROME,
		[
			'--headless=new',
			'--remote-debugging-port=0',
			`--user-data-dir=${ PROFILE }`,
			'--no-first-run',
			'--no-sandbox',
			'--disable-gpu',
			'--disable-dev-shm-usage',
			'--window-size=1400,1200',
			'about:blank',
		],
		{ stdio: 'ignore' }
	);

	let cdp;
	try {
		let port;
		for ( let i = 0; i < 150; i++ ) {
			try {
				port = readFileSync( join( PROFILE, 'DevToolsActivePort' ), 'utf8' ).split( '\n' )[ 0 ].trim();
				if ( port ) {
					break;
				}
			} catch {
			}
			await sleep( 200 );
		}
		if ( ! port ) {
			throw new Error( 'Chrome never reported a DevTools port' );
		}

		let ws;
		for ( let i = 0; i < 100; i++ ) {
			try {
				const targets = await fetch( `http://127.0.0.1:${ port }/json/list` ).then( ( r ) => r.json() );
				const page = targets.find( ( t ) => t.type === 'page' );
				if ( page?.webSocketDebuggerUrl ) {
					ws = new WebSocket( page.webSocketDebuggerUrl );
					await new Promise( ( res, rej ) => {
						ws.addEventListener( 'open', res, { once: true } );
						ws.addEventListener( 'error', rej, { once: true } );
					} );
					break;
				}
			} catch {
			}
			await sleep( 200 );
		}
		if ( ! ws ) {
			throw new Error( 'Chrome DevTools endpoint never came up' );
		}

		cdp = new Cdp( ws );
		await cdp.send( 'Page.enable' );
		await cdp.send( 'Runtime.enable' );

		await cdp.send( 'Fetch.enable', {
			patterns: [ { urlPattern: '*rigpolice.com/*.json*' } ],
		} );
		cdp.on( 'Fetch.requestPaused', async ( { requestId, request } ) => {
			const body = request.url.includes( 'games.json' ) ? GAMES : EMBEDS;
			await cdp.send( 'Fetch.fulfillRequest', {
				requestId,
				responseCode: 200,
				responseHeaders: [
					{ name: 'Content-Type', value: 'application/json' },
					{ name: 'Access-Control-Allow-Origin', value: '*' },
				],
				body: Buffer.from( JSON.stringify( body ) ).toString( 'base64' ),
			} );
		} );

		await cdp.send( 'Page.navigate', { url: `${ BASE }/wp-login.php` } );
		await cdp.until( 'document.querySelector("#user_login")', 'the login form' );
		await cdp.eval( `
			document.querySelector( '#user_login' ).value = ${ JSON.stringify( USER ) };
			document.querySelector( '#user_pass' ).value = ${ JSON.stringify( PASS ) };
			document.querySelector( '#loginform' ).submit();
			return true;
		` );
		await cdp.until( 'document.body.classList.contains("wp-admin")', 'wp-admin' );

		await cdp.send( 'Page.navigate', { url: `${ BASE }/wp-admin/post-new.php` } );
		await cdp.until( 'window.wp && wp.data && wp.data.select("core/block-editor")', 'the block editor' );
		await cdp.until( 'document.querySelector("iframe[name=\\"editor-canvas\\"]")', 'the editor canvas' );
		await cdp.eval( `
			wp.data.dispatch( 'core/preferences' )?.set( 'core/edit-post', 'welcomeGuide', false );
			return true;
		` );
		await cdp.until(
			`( () => {
				const sel = wp.data.select( 'core/block-editor' );
				if ( sel.getBlocks().some( ( b ) => b.name === 'rigpolice/embed' ) ) { return true; }
				wp.data.dispatch( 'core/block-editor' ).insertBlock(
					wp.blocks.createBlock( 'rigpolice/embed', {} )
				);
				return false;
			} )()`,
			'the block to be inserted'
		);

		const TOGGLE = 'iframe[name="editor-canvas"]';
		try {
			await cdp.until(
				`document.querySelector('${ TOGGLE }')?.contentDocument?.querySelector('.rigpolice-embed__field .components-button')`,
				'the tool picker button'
			);
		} catch ( e ) {
			const why = await cdp.eval( `
				const f = document.querySelector( 'iframe[name="editor-canvas"]' );
				const doc = f && f.contentDocument;
				const block = doc && doc.querySelector( '.wp-block-rigpolice-embed' );
				return {
					blockRegistered: !! wp.blocks.getBlockType( 'rigpolice/embed' ),
					blocksInEditor: wp.data.select( 'core/block-editor' ).getBlocks().map( ( b ) => b.name ),
					canvasFound: !! doc,
					blockInCanvas: !! block,
					placeholder: block ? block.innerText.slice( 0, 300 ) : null,
				};
			` );
			throw new Error( `${ e.message } — ${ JSON.stringify( why ) }` );
		}

		const clicked = await cdp.eval( `
			const f = document.querySelector( 'iframe[name="editor-canvas"]' );
			const fr = f.getBoundingClientRect();
			const b = f.contentDocument.querySelector( '.rigpolice-embed__field .components-button' );
			const r = b.getBoundingClientRect();
			return { x: fr.x + r.x + r.width / 2, y: fr.y + r.y + r.height / 2 };
		` );
		for ( const type of [ 'mousePressed', 'mouseReleased' ] ) {
			await cdp.send( 'Input.dispatchMouseEvent', {
				type,
				x: clicked.x,
				y: clicked.y,
				button: 'left',
				clickCount: 1,
			} );
		}
		await sleep( 700 );

		const focus = await cdp.eval( `
			const pop = document.querySelector( '.rigpolice-embed__picker' );
			const a = document.activeElement;
			const tabbables = pop ? [ ...pop.querySelectorAll( 'button, input, [tabindex]:not([tabindex="-1"])' ) ] : [];
			return {
				popover: !! pop,
				tag: a && a.tagName,
				role: a && a.getAttribute( 'role' ),
				firstTabbableIsChip: !! ( tabbables[ 0 ] && tabbables[ 0 ].classList.contains( 'rigpolice-embed__section' ) ),
				options: pop ? pop.querySelectorAll( '[role="option"]' ).length : 0,
			};
		` );
		ok( focus.popover, 'the tool picker opens a popover', JSON.stringify( focus ) );
		ok(
			focus.tag === 'INPUT' && focus.role === 'combobox',
			'focus lands in the search field, not on a section chip',
			JSON.stringify( focus )
		);
		ok(
			focus.firstTabbableIsChip,
			'(the test discriminates: a chip really is the popover\'s first tabbable)',
			JSON.stringify( focus )
		);
		ok( focus.options > 0, 'the suggestion list is expanded on open, with no typing', JSON.stringify( focus ) );

		const before = await cdp.eval(
			`return document.querySelector('.rigpolice-embed__picker input[role=combobox]').getAttribute('aria-activedescendant');`
		);
		await cdp.key( 'ArrowDown', 'ArrowDown', 40 );
		await cdp.key( 'ArrowDown', 'ArrowDown', 40 );
		const after = await cdp.eval(
			`return document.querySelector('.rigpolice-embed__picker input[role=combobox]').getAttribute('aria-activedescendant');`
		);
		ok( before !== after, 'ArrowDown moves the highlighted suggestion', `${ before } -> ${ after }` );

		await cdp.key( 'Enter', 'Enter', 13 );
		await sleep( 500 );
		const attrs = await cdp.eval( `
			const b = wp.data.select( 'core/block-editor' ).getBlocks().find( ( x ) => x.name === 'rigpolice/embed' );
			return b ? b.attributes : null;
		` );
		ok( !! attrs && !! attrs.tool, 'Enter commits the highlighted tool', JSON.stringify( attrs ) );

		await cdp.eval( `
			wp.data.dispatch( 'core/edit-post' ).openGeneralSidebar( 'edit-post/block' );
			return true;
		` );
		await sleep( 500 );
		const review = await cdp.eval( `
			const a = document.querySelector( '.rigpolice-embed__review a' );
			return { href: a ? a.getAttribute( 'href' ) : null, inCanvas: !! document.querySelector( 'iframe[name="editor-canvas"]' ).contentDocument.querySelector( '.rigpolice-embed__review' ) };
		` );
		ok(
			review.href === 'https://wordpress.org/support/plugin/rigpolice-embed/reviews/#new-post' && ! review.inCanvas,
			'the block sidebar, and only the sidebar, links to the WordPress.org review form',
			JSON.stringify( review )
		);

		const registered = await cdp.eval( `
			const t = wp.blocks.getBlockType( 'rigpolice/embed' );
			return [ 'modekind', 'mode', 'modelink' ].map( ( k ) => t && t.attributes && t.attributes[ k ] ? [ t.attributes[ k ].type, t.attributes[ k ].default ] : null );
		` );
		ok(
			JSON.stringify( registered ) === JSON.stringify( [ [ 'string', '' ], [ 'string', '' ], [ 'string', '' ] ] ),
			'modekind, mode and modelink are registered as string attributes defaulting to empty',
			JSON.stringify( registered )
		);

		const blockId = `wp.data.select( 'core/block-editor' ).getBlocks().find( ( x ) => x.name === 'rigpolice/embed' ).clientId`;
		const setAttrs = ( a ) =>
			cdp.eval( `wp.data.dispatch( 'core/block-editor' ).updateBlockAttributes( ${ blockId }, ${ JSON.stringify( a ) } ); return true;` );
		const attrsNow = () =>
			cdp.eval( `return wp.data.select( 'core/block-editor' ).getBlock( ${ blockId } ).attributes;` );
		const fieldsNow = async () => {
			await sleep( 400 );
			return cdp.eval( `
				const doc = document.querySelector( 'iframe[name="editor-canvas"]' ).contentDocument;
				return [ ...doc.querySelectorAll( '.rigpolice-embed__field' ) ].map( ( f ) => ( {
					label: f.querySelector( '.rigpolice-embed__field-label' ).textContent,
					aria: f.querySelector( 'button' ).getAttribute( 'aria-label' ),
					alert: f.querySelector( '[role="alert"]' ) ? f.querySelector( '[role="alert"]' ).textContent : null,
				} ) );
			` );
		};
		const mouse = async ( p ) => {
			for ( const type of [ 'mousePressed', 'mouseReleased' ] ) {
				await cdp.send( 'Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount: 1 } );
			}
			await sleep( 700 );
		};
		const openField = async ( label ) =>
			mouse(
				await cdp.eval( `
					const f = document.querySelector( 'iframe[name="editor-canvas"]' );
					const fr = f.getBoundingClientRect();
					const field = [ ...f.contentDocument.querySelectorAll( '.rigpolice-embed__field' ) ].find(
						( x ) => x.querySelector( '.rigpolice-embed__field-label' ).textContent === ${ JSON.stringify( label ) }
					);
					const r = field.querySelector( 'button' ).getBoundingClientRect();
					return { x: fr.x + r.x + r.width / 2, y: fr.y + r.y + r.height / 2 };
				` )
			);
		const optionTexts = () =>
			cdp.eval( `return [ ...document.querySelectorAll( '.rigpolice-embed__picker [role="option"]' ) ].map( ( o ) => o.textContent );` );
		const pickOption = async ( text ) =>
			mouse(
				await cdp.eval( `
					const o = [ ...document.querySelectorAll( '.rigpolice-embed__picker [role="option"]' ) ].find( ( x ) => x.textContent === ${ JSON.stringify( text ) } );
					const r = o.getBoundingClientRect();
					return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
				` )
			);
		const popoverOpen = () => cdp.eval( `return !! document.querySelector( '.rigpolice-embed__picker' );` );
		const labels = ( fields ) => fields.map( ( f ) => f.label ).join( ',' );

		await setAttrs( { tool: 'mouse-test', modekind: '', mode: '', modelink: '' } );
		let fields = await fieldsNow();
		ok( labels( fields ) === 'Tool', 'a tool without modes shows no Mode field', JSON.stringify( fields ) );

		await setAttrs( { tool: 'cps-test' } );
		fields = await fieldsNow();
		ok( labels( fields ) === 'Tool,Mode', 'a tool with modes shows the Mode field after the Tool field', JSON.stringify( fields ) );
		ok( fields[ 1 ] && fields[ 1 ].aria === 'Mode: Default', 'the Mode field reads Default when no mode is set', JSON.stringify( fields ) );
		ok( ! fields[ 1 ] || fields[ 1 ].alert === null, 'no warning while the mode is empty', JSON.stringify( fields ) );

		await openField( 'Mode' );
		const modeOptions = await optionTexts();
		ok(
			JSON.stringify( modeOptions ) === JSON.stringify( [ 'Default', 'CPS Test 1 Second', 'CPS Test 30 Seconds' ] ),
			'the Mode list is Default, then the catalog modes in order',
			JSON.stringify( modeOptions )
		);

		await pickOption( 'CPS Test 30 Seconds' );
		let a = await attrsNow();
		ok(
			a.modekind === 'duration' && a.mode === '30' && a.modelink === '/mouse/tests/cps-test-30-seconds/?ref=embed',
			'picking a mode stores its kind, value and link',
			JSON.stringify( a )
		);
		ok( ! ( await popoverOpen() ), 'picking a mode closes the picker' );
		fields = await fieldsNow();
		ok( fields[ 1 ] && fields[ 1 ].aria === 'Mode: CPS Test 30 Seconds', 'the Mode field shows the picked label', JSON.stringify( fields ) );

		await openField( 'Mode' );
		await pickOption( 'Default' );
		a = await attrsNow();
		ok( a.modekind === '' && a.mode === '' && a.modelink === '', 'picking Default clears the mode, kind and link', JSON.stringify( a ) );
		ok( ! ( await popoverOpen() ), 'picking Default closes the picker' );

		await setAttrs( { modekind: 'duration', mode: '1', modelink: '/mouse/tests/cps-test-1-second/?ref=embed' } );
		await openField( 'Tool' );
		await pickOption( 'Keyboard Test • keyboard' );
		a = await attrsNow();
		ok(
			a.tool === 'key-test' && a.modekind === '' && a.mode === '' && a.modelink === '',
			'changing the tool clears the mode, kind and link',
			JSON.stringify( a )
		);

		await setAttrs( { tool: 'cps-test', modekind: 'duration', mode: '45', modelink: '/gone/?ref=embed' } );
		fields = await fieldsNow();
		ok(
			fields[ 1 ] && fields[ 1 ].alert !== null && fields[ 1 ].alert.includes( '45' ) && ! /still/i.test( fields[ 1 ].alert ),
			'a saved mode missing from the catalog raises a warning that names it and promises nothing',
			JSON.stringify( fields )
		);
		await openField( 'Mode' );
		const orphanOptions = await optionTexts();
		ok(
			orphanOptions[ orphanOptions.length - 1 ] === '45 (no longer in the catalog)',
			'the stale mode stays in the list, marked as no longer in the catalog',
			JSON.stringify( orphanOptions )
		);
		await pickOption( 'Default' );

		await setAttrs( { tool: 'mouse-test', modekind: 'duration', mode: '45', modelink: '' } );
		fields = await fieldsNow();
		ok(
			labels( fields ) === 'Tool,Mode' && fields[ 1 ].alert !== null,
			'a stale mode on a tool with no modes still shows the Mode field with its warning',
			JSON.stringify( fields )
		);

		await setAttrs( { tool: 'cps-test', modekind: 'oldkind', mode: '1', modelink: '' } );
		fields = await fieldsNow();
		ok(
			fields[ 1 ] && fields[ 1 ].alert !== null && fields[ 1 ].alert.includes( 'The saved mode 1 is no longer' ),
			'a saved mode whose kind no longer matches the tool raises the same warning',
			JSON.stringify( fields )
		);
		await openField( 'Mode' );
		const staleKindOptions = await optionTexts();
		ok(
			staleKindOptions[ staleKindOptions.length - 1 ] === '1 (no longer in the catalog)',
			'the stale-kind mode is listed as no longer in the catalog',
			JSON.stringify( staleKindOptions )
		);
		await pickOption( 'Default' );

		console.log( `\n${ passed } passed, ${ failed } failed` );
		process.exit( failed > 0 ? 1 : 0 );
	} catch ( e ) {
		console.log( `FAIL - harness error: ${ e.message }` );
		console.log( `\n${ passed } passed, ${ failed + 1 } failed` );
		process.exit( 1 );
	} finally {
		chrome.kill( 'SIGKILL' );
		rmSync( PROFILE, { recursive: true, force: true } );
	}
}

main();
