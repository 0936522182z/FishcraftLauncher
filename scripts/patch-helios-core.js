#!/usr/bin/env node
'use strict'

/**
 * Patches node_modules/helios-core (MicrosoftAuth) so that:
 *
 *   1. The legacy nativeclient redirect URI is not used anymore (Microsoft redirects
 *      it to /common/wrongplace).
 *   2. getAccessToken(code, refresh, clientId, codeVerifier?, redirectUri?) supports PKCE
 *      and the loopback redirect: when redeeming an authorization code it sends
 *      `code_verifier` and the exact `redirect_uri` used for the authorize request
 *      (default http://localhost) to the /consumers/oauth2/v2.0/token endpoint.
 *      Without it Microsoft answers:
 *        invalid_request: Proof Key for Code Exchange is required for
 *        cross-origin authorization code redemption.
 *   3. The matching TypeScript declarations (.d.ts) are updated.
 *
 * The script runs from "postinstall" and is idempotent: running it again on an
 * already patched install changes nothing.
 */

const fs = require('fs')
const path = require('path')

const restDir = path.join(__dirname, '..', 'node_modules', 'helios-core', 'dist', 'microsoft', 'rest')
const jsTarget = path.join(restDir, 'MicrosoftAuth.js')
const dtsTarget = path.join(restDir, 'MicrosoftAuth.d.ts')

const OLD_REDIRECT_URI = 'https://login.microsoftonline.com/common/oauth2/nativeclient'
const NEW_REDIRECT_URI = 'http://localhost'

const PKCE_JS_METHOD = `static async getAccessToken(code, refresh, clientId, codeVerifier, redirectUri) {
        try {
            // Must be identical to the redirect_uri of the authorize request
            // (loopback: http://localhost:<port>). Defaults to http://localhost.
            const BASE_FORM = {
                client_id: clientId,
                scope: 'XboxLive.signin',
                redirect_uri: (typeof redirectUri === 'string' && redirectUri.length > 0) ? redirectUri : 'http://localhost',
            };
            let form;
            if (refresh) {
                form = {
                    ...BASE_FORM,
                    refresh_token: code,
                    grant_type: 'refresh_token'
                };
            }
            else {
                // PKCE (RFC 7636): the verifier that matches the code_challenge sent
                // in the authorize request is mandatory when redeeming the code.
                if (typeof codeVerifier !== 'string' || codeVerifier.length === 0) {
                    throw new Error('code_verifier is required (PKCE) when redeeming an authorization code.');
                }
                form = {
                    ...BASE_FORM,
                    code: code,
                    grant_type: 'authorization_code',
                    code_verifier: codeVerifier
                };
            }
            const res = await got_1.default.post(this.TOKEN_ENDPOINT, {
                form,
                responseType: 'json',
                timeout: { request: 30000 }
            });
            return {
                data: res.body,
                responseStatus: RestResponse_1.RestResponseStatus.SUCCESS
            };
        }
        catch (error) {
            return MicrosoftAuth.handleGotError(\`Get \${refresh ? 'Refresh' : 'Auth'} Token\`, error, () => null);
        }
    }`

function read(file) {
    return fs.readFileSync(file, 'utf8')
}

function write(file, content) {
    fs.writeFileSync(file, content)
}

function patchJs() {
    if (!fs.existsSync(jsTarget)) {
        console.warn(`[helios-core patch] Target not found: ${jsTarget}`)
        return
    }

    const original = read(jsTarget)
    let source = original
    const notes = []

    // 1. Redirect URI
    if (source.includes(OLD_REDIRECT_URI)) {
        source = source.split(OLD_REDIRECT_URI).join(NEW_REDIRECT_URI)
        notes.push('redirect URI -> http://localhost')
    }

    // 2. PKCE + loopback redirect support in getAccessToken (upgrades any earlier state:
    //    original, redirect-only patch, or the first PKCE patch without redirectUri).
    if (!source.includes('redirectUri')) {
        const methodRegex = /static async getAccessToken\([^)]*\) \{[\s\S]*?\r?\n {4}\}(?=\r?\n {4}\/\*\*\r?\n {5}\* Authenticate with Xbox Live)/
        if (methodRegex.test(source)) {
            source = source.replace(methodRegex, () => PKCE_JS_METHOD)
            if (!source.includes('@param codeVerifier')) {
                source = source.replace(
                    / {5}\* @param clientId The Azure Application \(client\) ID\.\r?\n/,
                    (match) => match + '     * @param codeVerifier PKCE code_verifier. Required when redeeming an authorization code (refresh = false).\n'
                )
            }
            source = source.replace(
                / {5}\* @param codeVerifier [^\r\n]*\r?\n/,
                (match) => match + '     * @param redirectUri The exact redirect_uri used for the authorize request (default http://localhost).\n'
            )
            notes.push('PKCE code_verifier + redirectUri support in getAccessToken')
        } else {
            console.warn('[helios-core patch] Could not locate getAccessToken in MicrosoftAuth.js; PKCE NOT applied')
        }
    }

    if (source !== original) {
        write(jsTarget, source)
        console.log(`[helios-core patch] MicrosoftAuth.js updated: ${notes.join(', ')}`)
    } else {
        console.log('[helios-core patch] MicrosoftAuth.js already up to date')
    }
}

function patchDts() {
    if (!fs.existsSync(dtsTarget)) {
        console.warn(`[helios-core patch] Target not found: ${dtsTarget}`)
        return
    }

    const original = read(dtsTarget)
    let source = original

    if (!source.includes('code_verifier')) {
        source = source.replace(
            /(export interface AuthTokenRequest extends AbstractTokenRequest \{\r?\n {4}grant_type: 'authorization_code';\r?\n {4}code: string;\r?\n)/,
            '$1    /** PKCE code_verifier matching the code_challenge sent to /authorize. */\n    code_verifier: string;\n'
        )
    }

    if (!source.includes('redirectUri')) {
        source = source.replace(
            /static getAccessToken\(code: string, refresh: boolean, clientId: string(?:, codeVerifier\?: string)?\): Promise</,
            'static getAccessToken(code: string, refresh: boolean, clientId: string, codeVerifier?: string, redirectUri?: string): Promise<'
        )
        if (!source.includes('@param codeVerifier')) {
            source = source.replace(
                / {5}\* @param clientId The Azure Application \(client\) ID\.\r?\n/,
                (match) => match + '     * @param codeVerifier PKCE code_verifier. Required when redeeming an authorization code (refresh = false).\n'
            )
        }
        source = source.replace(
            / {5}\* @param codeVerifier [^\r\n]*\r?\n/,
            (match) => match + '     * @param redirectUri The exact redirect_uri used for the authorize request (default http://localhost).\n'
        )
    }

    if (source !== original) {
        write(dtsTarget, source)
        console.log('[helios-core patch] MicrosoftAuth.d.ts updated (PKCE types)')
    } else {
        console.log('[helios-core patch] MicrosoftAuth.d.ts already up to date')
    }
}

patchJs()
patchDts()