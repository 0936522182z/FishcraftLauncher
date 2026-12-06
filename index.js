const remoteMain = require('@electron/remote/main')
remoteMain.initialize()

// Requirements
const { app, BrowserWindow, ipcMain, Menu, shell } = require('electron')
const autoUpdater                       = require('electron-updater').autoUpdater
const ejse                              = require('ejs-electron')
const crypto                            = require('crypto')
const http                              = require('http')
const fs                                = require('fs')
const isDev                             = require('./app/assets/js/isdev')
const path                              = require('path')
const semver                            = require('semver')
const { pathToFileURL }                 = require('url')
const { AZURE_CLIENT_ID, MSFT_OPCODE, MSFT_REPLY_TYPE, MSFT_ERROR, SHELL_OPCODE } = require('./app/assets/js/ipcconstants')
const LangLoader                        = require('./app/assets/js/langloader')

// Setup Lang
LangLoader.setupLanguage()

// Setup auto updater.
function initAutoUpdater(event, data) {

    if(data){
        autoUpdater.allowPrerelease = true
    } else {
        // Defaults to true if application version contains prerelease components (e.g. 0.12.1-alpha.1)
        // autoUpdater.allowPrerelease = true
    }
    
    if(isDev){
        autoUpdater.autoInstallOnAppQuit = false
        autoUpdater.updateConfigPath = path.join(__dirname, 'dev-app-update.yml')
    }
    if(process.platform === 'darwin'){
        autoUpdater.autoDownload = false
    }
    autoUpdater.on('update-available', (info) => {
        event.sender.send('autoUpdateNotification', 'update-available', info)
    })
    autoUpdater.on('update-downloaded', (info) => {
        event.sender.send('autoUpdateNotification', 'update-downloaded', info)
    })
    autoUpdater.on('update-not-available', (info) => {
        event.sender.send('autoUpdateNotification', 'update-not-available', info)
    })
    autoUpdater.on('checking-for-update', () => {
        event.sender.send('autoUpdateNotification', 'checking-for-update')
    })
    autoUpdater.on('error', (err) => {
        event.sender.send('autoUpdateNotification', 'realerror', err)
    }) 
}

// Open channel to listen for update actions.
ipcMain.on('autoUpdateAction', (event, arg, data) => {
    switch(arg){
        case 'initAutoUpdater':
            console.log('Initializing auto updater.')
            initAutoUpdater(event, data)
            event.sender.send('autoUpdateNotification', 'ready')
            break
        case 'checkForUpdate':
            autoUpdater.checkForUpdates()
                .catch(err => {
                    event.sender.send('autoUpdateNotification', 'realerror', err)
                })
            break
        case 'allowPrereleaseChange':
            if(!data){
                const preRelComp = semver.prerelease(app.getVersion())
                if(preRelComp != null && preRelComp.length > 0){
                    autoUpdater.allowPrerelease = true
                } else {
                    autoUpdater.allowPrerelease = data
                }
            } else {
                autoUpdater.allowPrerelease = data
            }
            break
        case 'installUpdateNow':
            autoUpdater.quitAndInstall()
            break
        default:
            console.log('Unknown argument', arg)
            break
    }
})
// Redirect distribution index event from preloader to renderer.
ipcMain.on('distributionIndexDone', (event, res) => {
    event.sender.send('distributionIndexDone', res)
})

// Handle trash item.
ipcMain.handle(SHELL_OPCODE.TRASH_ITEM, async (event, ...args) => {
    try {
        await shell.trashItem(args[0])
        return {
            result: true
        }
    } catch(error) {
        return {
            result: false,
            error: error
        }
    }
})

// Disable hardware acceleration.
// https://electronjs.org/docs/tutorial/offscreen-rendering
app.disableHardwareAcceleration()


// ---------------------------------------------------------------------------
// Microsoft Auth Login (system browser + loopback redirect + PKCE)
//
// 1. A tiny HTTP server is started on a free port bound to the loopback
//    interface only (127.0.0.1, and ::1 when available).
// 2. The authorize URL (with PKCE code_challenge + state) is opened in the
//    user's default browser. redirect_uri = http://localhost:<port>
//    (Azure: register http://localhost under "Mobile and desktop applications";
//    Microsoft ignores the port for loopback redirects.)
// 3. Microsoft redirects the browser back to the local server with ?code=...
//    The server validates it, shows a "login successful" page and shuts down.
// 4. code + code_verifier + redirect_uri are handed to the renderer, which
//    redeems the token (the redirect_uri must be identical to the one above).
// ---------------------------------------------------------------------------
const MICROSOFT_AUTHORIZE_ENDPOINT = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize'
const MSFT_LOGIN_TIMEOUT_MS = 5 * 60 * 1000

// Printed on every launch so it is obvious which login code is actually running.
console.log('[Fishcraft] Microsoft login build: system browser + loopback redirect + PKCE (2026-12-06)')

/**
 * Generate a PKCE (RFC 7636) verifier/challenge pair.
 *
 * - code_verifier: 32 random bytes encoded as base64url (43 characters, within the 43-128 limit).
 * - code_challenge: BASE64URL(SHA-256(code_verifier)), used with code_challenge_method=S256.
 *
 * @returns {{codeVerifier: string, codeChallenge: string}}
 */
function generatePkcePair() {
    const codeVerifier = crypto.randomBytes(32).toString('base64url')
    const codeChallenge = crypto.createHash('sha256').update(codeVerifier, 'ascii').digest('base64url')
    return { codeVerifier, codeChallenge }
}

function escapeHtml(value) {
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;')
}

/**
 * Page shown in the browser after Microsoft redirects back to the launcher.
 * Static markup only (the response CSP forbids scripts).
 */
function renderLoginResultPage(success, detail) {
    const title = success ? 'เข้าสู่ระบบสำเร็จ' : 'เข้าสู่ระบบไม่สำเร็จ'
    const subtitle = success ? 'Login successful' : 'Login failed'
    const body = success
        ? 'คุณสามารถปิดหน้านี้และกลับไปที่ Fishcraft Launcher ได้เลย<br>You can close this tab and return to Fishcraft Launcher.'
        : 'กลับไปที่ Fishcraft Launcher แล้วลองใหม่อีกครั้ง<br>Return to Fishcraft Launcher and try again.'
    const color = success ? '#2ecc9a' : '#ff6b6b'
    return `<!DOCTYPE html>
<html lang="th"><head><meta charset="utf-8"><title>Fishcraft Launcher</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
html,body{height:100%;margin:0}
body{display:flex;align-items:center;justify-content:center;background:#0b0d14;color:#e8eaf2;font-family:Segoe UI,Tahoma,sans-serif}
.card{max-width:420px;margin:24px;padding:40px 36px;text-align:center;background:#161a26;border:1px solid #232a3d;border-radius:20px}
.icon{width:64px;height:64px;line-height:64px;margin:0 auto 20px;border-radius:50%;border:2px solid ${color};color:${color};font-size:32px}
h1{margin:0 0 4px;font-size:22px}
h2{margin:0 0 18px;font-size:13px;font-weight:400;color:#8b93aa;letter-spacing:1px;text-transform:uppercase}
p{margin:0;font-size:14px;line-height:1.7;color:#b4bacd}
code{display:block;margin-top:16px;font-size:12px;color:#8b93aa;word-break:break-word}
</style></head><body><div class="card">
<div class="icon">${success ? '&#10003;' : '&#10005;'}</div>
<h1>${title}</h1><h2>${subtitle}</h2>
<p>${body}</p>${detail ? `<code>${escapeHtml(detail)}</code>` : ''}
</div></body></html>`
}

/**
 * Start the loopback server(s) on a free port. IPv4 loopback is mandatory;
 * IPv6 loopback is best effort because a browser may resolve "localhost" to ::1.
 *
 * @returns {Promise<{port: number, servers: http.Server[]}>}
 */
async function startLoopbackServers(requestHandler) {
    const primary = http.createServer(requestHandler)
    await new Promise((resolve, reject) => {
        primary.once('error', reject)
        primary.listen(0, '127.0.0.1', resolve)
    })
    primary.on('error', (error) => console.error('Microsoft login loopback server error:', error))
    const port = primary.address().port
    const servers = [primary]

    const secondary = http.createServer(requestHandler)
    secondary.on('error', () => { /* IPv6 loopback unavailable or busy: ignore. */ })
    const ipv6Ok = await new Promise((resolve) => {
        secondary.once('error', () => resolve(false))
        secondary.listen(port, '::1', () => resolve(true))
    })
    if (ipv6Ok) {
        servers.push(secondary)
    }

    return { port, servers }
}

function closeLoopbackServers(servers) {
    for (const server of servers) {
        try {
            server.close()
            if (typeof server.closeAllConnections === 'function') {
                server.closeAllConnections()
            }
        } catch (error) {
            console.warn('Failed to close Microsoft login loopback server:', error && error.message)
        }
    }
}

// The login attempt currently in progress (if any).
let msftLoginSession

ipcMain.on(MSFT_OPCODE.OPEN_LOGIN, async (ipcEvent, ...arguments_) => {
    const viewSuccess = arguments_[0]
    const viewOnClose = arguments_[1]

    if (msftLoginSession) {
        ipcEvent.reply(MSFT_OPCODE.REPLY_LOGIN, MSFT_REPLY_TYPE.ERROR, MSFT_ERROR.ALREADY_OPEN, viewOnClose)
        return
    }

    const session = { settled: false, servers: [], timer: null, cancel: null }
    msftLoginSession = session

    // PKCE values for THIS login attempt only. The verifier is only ever handed to
    // the renderer together with the authorization code (SUCCESS reply below).
    // It is never logged.
    const { codeVerifier, codeChallenge } = generatePkcePair()
    const oauthState = crypto.randomBytes(16).toString('base64url')
    let port
    let redirectUri

    /**
     * Answer the renderer exactly once, stop the timer and shut the servers down.
     */
    const finish = (sendReply, focusLauncher) => {
        if (session.settled) {
            return
        }
        session.settled = true
        clearTimeout(session.timer)
        if (msftLoginSession === session) {
            msftLoginSession = undefined
        }

        try {
            sendReply()
        } catch (error) {
            // The renderer may have been destroyed; never let this crash the main process.
            console.error('Unable to send Microsoft login reply to renderer:', error)
        }

        if (focusLauncher && win && !win.isDestroyed()) {
            try {
                if (win.isMinimized()) {
                    win.restore()
                }
                win.show()
                win.focus()
            } catch (error) {
                console.warn('Unable to focus launcher window:', error && error.message)
            }
        }

        // Give the browser a moment to receive the result page before closing.
        setTimeout(() => closeLoopbackServers(session.servers), 1500)
    }

    session.cancel = () => {
        finish(() => ipcEvent.reply(MSFT_OPCODE.REPLY_LOGIN, MSFT_REPLY_TYPE.ERROR, MSFT_ERROR.NOT_FINISHED, viewOnClose), true)
    }

    const onRequest = (req, res) => {
        const respond = (status, html) => {
            res.writeHead(status, {
                'Content-Type': 'text/html; charset=utf-8',
                'Cache-Control': 'no-store',
                'Referrer-Policy': 'no-referrer',
                'X-Content-Type-Options': 'nosniff',
                'Content-Security-Policy': 'default-src \'none\'; style-src \'unsafe-inline\'',
                'Connection': 'close'
            })
            res.end(html)
        }

        // Only accept requests addressed to our own loopback origin (DNS rebinding guard).
        const hostHeader = req.headers.host
        if (hostHeader !== `localhost:${port}` && hostHeader !== `127.0.0.1:${port}` && hostHeader !== `[::1]:${port}`) {
            respond(400, renderLoginResultPage(false, 'Bad request'))
            return
        }
        if (req.method !== 'GET') {
            respond(405, renderLoginResultPage(false, 'Method not allowed'))
            return
        }

        let requestUrl
        try {
            requestUrl = new URL(req.url, `http://localhost:${port}`)
        } catch (error) {
            respond(400, renderLoginResultPage(false, 'Bad request'))
            return
        }

        // Ignore favicon.ico and anything else that is not the redirect target.
        if (requestUrl.pathname !== '/') {
            res.writeHead(404, { 'Connection': 'close' })
            res.end()
            return
        }

        const queryMap = Object.fromEntries(requestUrl.searchParams.entries())

        // Not an OAuth response (e.g. someone opened the URL manually): do not end the login.
        if (!queryMap.code && !queryMap.error) {
            respond(400, renderLoginResultPage(false, 'No authorization response'))
            return
        }
        if (session.settled) {
            respond(410, renderLoginResultPage(false, 'This login attempt has already finished'))
            return
        }

        // CSRF protection: the state must match what we sent. Microsoft echoes it
        // on both success and error redirects. Report it through the normal
        // "error" path so the user sees a message instead of a silent failure.
        if (!queryMap.error && queryMap.state !== oauthState) {
            console.error('Microsoft OAuth callback rejected: state mismatch.')
            queryMap.error = 'invalid_state'
            queryMap.error_description = 'The login response could not be verified. Please try again.'
            delete queryMap.code
        }

        console.log('Microsoft OAuth callback received:', {
            hasCode: Boolean(queryMap.code),
            error: queryMap.error || null,
            errorDescription: queryMap.error_description || null
        })

        finish(() => {
            // 4th/5th arguments: the PKCE code_verifier that pairs with the code_challenge
            // sent in the authorize URL, and the exact redirect_uri that was used. Both are
            // sent separately from queryMap so nothing in the (remote-controlled) query
            // string can override them.
            ipcEvent.reply(MSFT_OPCODE.REPLY_LOGIN, MSFT_REPLY_TYPE.SUCCESS, queryMap, viewSuccess, codeVerifier, redirectUri)
        }, true)

        if (queryMap.error) {
            respond(400, renderLoginResultPage(false, queryMap.error))
        } else {
            respond(200, renderLoginResultPage(true))
        }
    }

    try {
        const started = await startLoopbackServers(onRequest)
        port = started.port
        session.servers = started.servers
        redirectUri = `http://localhost:${port}`
    } catch (error) {
        console.error('Unable to start Microsoft login loopback server:', error)
        finish(() => ipcEvent.reply(MSFT_OPCODE.REPLY_LOGIN, MSFT_REPLY_TYPE.ERROR, MSFT_ERROR.LOAD_FAILED, viewOnClose), true)
        return
    }

    // Never leave the launcher waiting forever if the browser tab is abandoned.
    session.timer = setTimeout(() => {
        console.warn('Microsoft login timed out waiting for the browser.')
        session.cancel()
    }, MSFT_LOGIN_TIMEOUT_MS)

    // XboxLive.signin is exposed through the consumer endpoint for personal Microsoft/Xbox accounts.
    const authorizeURL = new URL(MICROSOFT_AUTHORIZE_ENDPOINT)
    authorizeURL.search = new URLSearchParams({
        prompt: 'select_account',
        client_id: AZURE_CLIENT_ID,
        response_type: 'code',
        scope: 'XboxLive.signin offline_access',
        redirect_uri: redirectUri,
        code_challenge: codeChallenge,
        code_challenge_method: 'S256',
        state: oauthState
    }).toString()
    console.log('Opening Microsoft OAuth authorize URL in the system browser:', authorizeURL.toString())

    try {
        await shell.openExternal(authorizeURL.toString())
    } catch (error) {
        console.error('Unable to open the system browser for Microsoft login:', error)
        finish(() => ipcEvent.reply(MSFT_OPCODE.REPLY_LOGIN, MSFT_REPLY_TYPE.ERROR, MSFT_ERROR.LOAD_FAILED, viewOnClose), true)
    }
})

// The user pressed "Cancel" on the waiting view.
ipcMain.on(MSFT_OPCODE.CANCEL_LOGIN, () => {
    if (msftLoginSession && typeof msftLoginSession.cancel === 'function') {
        msftLoginSession.cancel()
    }
})

// Microsoft Auth Logout
let msftLogoutWindow
let msftLogoutSuccess
let msftLogoutSuccessSent
ipcMain.on(MSFT_OPCODE.OPEN_LOGOUT, (ipcEvent, uuid, isLastAccount) => {
    if (msftLogoutWindow) {
        ipcEvent.reply(MSFT_OPCODE.REPLY_LOGOUT, MSFT_REPLY_TYPE.ERROR, MSFT_ERROR.ALREADY_OPEN)
        return
    }

    msftLogoutSuccess = false
    msftLogoutSuccessSent = false
    msftLogoutWindow = new BrowserWindow({
        title: LangLoader.queryJS('index.microsoftLogoutTitle'),
        backgroundColor: '#222222',
        width: 520,
        height: 600,
        frame: true,
        icon: getPlatformIcon('SealCircle')
    })

    msftLogoutWindow.on('closed', () => {
        msftLogoutWindow = undefined
    })

    msftLogoutWindow.on('close', () => {
        if(!msftLogoutSuccess) {
            ipcEvent.reply(MSFT_OPCODE.REPLY_LOGOUT, MSFT_REPLY_TYPE.ERROR, MSFT_ERROR.NOT_FINISHED)
        } else if(!msftLogoutSuccessSent) {
            msftLogoutSuccessSent = true
            ipcEvent.reply(MSFT_OPCODE.REPLY_LOGOUT, MSFT_REPLY_TYPE.SUCCESS, uuid, isLastAccount)
        }
    })
    
    msftLogoutWindow.webContents.on('did-navigate', (_, uri) => {
        if(uri.startsWith('https://login.microsoftonline.com/common/oauth2/v2.0/logoutsession')) {
            msftLogoutSuccess = true
            setTimeout(() => {
                if(!msftLogoutSuccessSent) {
                    msftLogoutSuccessSent = true
                    ipcEvent.reply(MSFT_OPCODE.REPLY_LOGOUT, MSFT_REPLY_TYPE.SUCCESS, uuid, isLastAccount)
                }

                if(msftLogoutWindow) {
                    msftLogoutWindow.close()
                    msftLogoutWindow = null
                }
            }, 5000)
        }
    })
    
    msftLogoutWindow.removeMenu()
    msftLogoutWindow.loadURL('https://login.microsoftonline.com/common/oauth2/v2.0/logout')
})

// Keep a global reference of the window object, if you don't, the window will
// be closed automatically when the JavaScript object is garbage collected.
let win

function createWindow() {

    win = new BrowserWindow({
        width: 1600,
        height: 900,
        icon: getPlatformIcon('SealCircle'),
        frame: false,
        webPreferences: {
            preload: path.join(__dirname, 'app', 'assets', 'js', 'preloader.js'),
            nodeIntegration: true,
            contextIsolation: false
        },
        backgroundColor: '#171614'
    })
    remoteMain.enable(win.webContents)

    const data = {
        bkid: Math.floor((Math.random() * fs.readdirSync(path.join(__dirname, 'app', 'assets', 'images', 'backgrounds')).length)),
        lang: (str, placeHolders) => LangLoader.queryEJS(str, placeHolders)
    }
    Object.entries(data).forEach(([key, val]) => ejse.data(key, val))

    win.loadURL(pathToFileURL(path.join(__dirname, 'app', 'app.ejs')).toString())

    /*win.once('ready-to-show', () => {
        win.show()
    })*/

    win.removeMenu()

    win.resizable = true

    win.on('closed', () => {
        win = null
    })
}

function createMenu() {
    
    if(process.platform === 'darwin') {

        // Extend default included application menu to continue support for quit keyboard shortcut
        let applicationSubMenu = {
            label: 'Application',
            submenu: [{
                label: 'About Application',
                selector: 'orderFrontStandardAboutPanel:'
            }, {
                type: 'separator'
            }, {
                label: 'Quit',
                accelerator: 'Command+Q',
                click: () => {
                    app.quit()
                }
            }]
        }

        // New edit menu adds support for text-editing keyboard shortcuts
        let editSubMenu = {
            label: 'Edit',
            submenu: [{
                label: 'Undo',
                accelerator: 'CmdOrCtrl+Z',
                selector: 'undo:'
            }, {
                label: 'Redo',
                accelerator: 'Shift+CmdOrCtrl+Z',
                selector: 'redo:'
            }, {
                type: 'separator'
            }, {
                label: 'Cut',
                accelerator: 'CmdOrCtrl+X',
                selector: 'cut:'
            }, {
                label: 'Copy',
                accelerator: 'CmdOrCtrl+C',
                selector: 'copy:'
            }, {
                label: 'Paste',
                accelerator: 'CmdOrCtrl+V',
                selector: 'paste:'
            }, {
                label: 'Select All',
                accelerator: 'CmdOrCtrl+A',
                selector: 'selectAll:'
            }]
        }

        // Bundle submenus into a single template and build a menu object with it
        let menuTemplate = [applicationSubMenu, editSubMenu]
        let menuObject = Menu.buildFromTemplate(menuTemplate)

        // Assign it to the application
        Menu.setApplicationMenu(menuObject)

    }

}

function getPlatformIcon(filename){
    let ext
    switch(process.platform) {
        case 'win32':
            ext = 'ico'
            break
        case 'darwin':
        case 'linux':
        default:
            ext = 'png'
            break
    }

    return path.join(__dirname, 'app', 'assets', 'images', `${filename}.${ext}`)
}

app.on('ready', createWindow)
app.on('ready', createMenu)

app.on('window-all-closed', () => {
    // On macOS it is common for applications and their menu bar
    // to stay active until the user quits explicitly with Cmd + Q
    if (process.platform !== 'darwin') {
        app.quit()
    }
})

app.on('activate', () => {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (win === null) {
        createWindow()
    }
})
