const { DistributionAPI } = require('helios-core/common')
const got = require('got')

const ConfigManager = require('./configmanager')

// Use a publishable/anon key only. Never put a service_role key in a launcher.
const SUPABASE_URL = (process.env.NEXT_PUBLIC_SUPABASE_URL ||
    'https://lgyhyymvetgiazmnevjx.supabase.co').replace(/\/+$/, '')
const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    'sb_publishable_6Boov6kmuEO-2MS8Dy1wMw_rBPL3Iso'

// Kept for compatibility with code which displays the distribution source.
exports.REMOTE_DISTRO_URL = `${SUPABASE_URL}/rest/v1`
const BYPASS_REMOTE_DISTRO = false
exports.BYPASS_REMOTE_DISTRO = BYPASS_REMOTE_DISTRO

function categoryType(category) {
    return String(category || '').toLowerCase() === 'mods' ? 'ForgeMod' : 'File'
}

function safeSlug(value, fallback) {
    const result = String(value || fallback)
        .replace(/\.[^/.]+$/, '')
        .replace(/[^a-zA-Z0-9._-]/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '')
        .toLowerCase()
    return result || fallback
}

function modulePath(category, fileName) {
    const name = String(fileName || 'file.bin').replace(/^[/\\]+/, '')
    switch (String(category || '').toLowerCase()) {
        case 'resourcepacks': return `resourcepacks/${name}`
        case 'shaderpacks': return `shaderpacks/${name}`
        case 'config': return `config/${name}`
        case 'overrides': return name
        default: return undefined
    }
}

class SupabaseDistributionAPI extends DistributionAPI {

    async fetchSupabase(path) {
        const response = await got.get(`${SUPABASE_URL}${path}`, {
            responseType: 'json',
            timeout: { request: 10000 },
            headers: {
                apikey: SUPABASE_KEY,
                Authorization: `Bearer ${SUPABASE_KEY}`,
                Accept: 'application/json'
            }
        })
        return response.body
    }

    async pullFromSupabase() {
        const [settingsRows, fileRows] = await Promise.all([
            this.fetchSupabase('/rest/v1/server_settings?select=*&id=eq.1&limit=1'),
            this.fetchSupabase('/rest/v1/launcher_files?select=*&order=id.asc')
        ])

        const settings = Array.isArray(settingsRows) ? (settingsRows[0] || {}) : {}
        const files = Array.isArray(fileRows) ? fileRows : []
        const local = await this.readDistributionFromFile(this.distroPath)
        const localServer = local?.servers?.[0] || {}

        const modules = files
            .filter(file => file && typeof file.file_url === 'string' && file.file_url.trim())
            .map((file, index) => {
                const version = safeSlug(file.version, '1.0.0')
                const name = file.file_name || `file-${index + 1}`
                const artifact = {
                    size: 0,
                    MD5: '00000000000000000000000000000000',
                    url: file.file_url.trim()
                }
                const relativePath = modulePath(file.category, name)
                if (relativePath) artifact.path = relativePath

                return {
                    id: `fishcraft.${safeSlug(file.category, 'file')}:${safeSlug(name, `file-${index + 1}`)}:${version}`,
                    name,
                    type: categoryType(file.category),
                    required: { value: true },
                    artifact
                }
            })

        const server = {
            id: localServer.id || 'fishcraft-main',
            name: settings.server_name || localServer.name || 'Fishcraft Launcher',
            description: localServer.description || 'Fishcraft Minecraft Server',
            icon: localServer.icon || '',
            version: settings.mc_version || localServer.version || '1.0.0',
            address: settings.server_ip || localServer.address || '127.0.0.1:25565',
            minecraftVersion: settings.mc_version || localServer.minecraftVersion || '1.20.1',
            discord: localServer.discord || {
                shortId: 'Fishcraft',
                largeImageText: settings.server_name || 'Fishcraft Launcher',
                largeImageKey: 'server-main'
            },
            mainServer: true,
            autoconnect: true,
            modules
        }

        return {
            version: local?.version || '1.0.0',
            discord: local?.discord || {
                clientId: '',
                smallImageText: 'Fishcraft Launcher',
                smallImageKey: 'fishcraft-logo'
            },
            java: local?.java || {
                oracle: 'https://www.oracle.com/java/technologies/downloads/'
            },
            rss: local?.rss || '',
            servers: [server]
        }
    }

    async _loadDistributionNullable() {
        try {
            const distribution = await this.pullFromSupabase()
            await this.writeDistributionToDisk(distribution)
            this.sourceMode = 'supabase'
            return distribution
        } catch (error) {
            DistributionAPI.log.error('Supabase distribution pull failed:', error?.message || error)
            this.sourceMode = 'local'
            return await this.readDistributionFromFile(this.distroPath)
        }
    }
}

const api = new SupabaseDistributionAPI(
    ConfigManager.getLauncherDirectory(),
    null, // Injected by the preloader.
    null, // Injected by the preloader.
    exports.REMOTE_DISTRO_URL,
    false
)

exports.DistroAPI = api
