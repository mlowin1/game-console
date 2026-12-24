// A successful library sync does not establish that the web store is signed in.
// Probe the actual Chromium partition and let GOG own the sign-in challenge.
const statusURL = 'https://www.gog.com/userData.json'
const signInURL = 'https://www.gog.com/account'
async function webUser(session) {
  const response = await session.fetch(statusURL, {
    credentials:'include', cache:'no-store', redirect:'error',
    signal:AbortSignal.timeout(5000),
  })
  if (!response.ok) throw Error('GOG storefront unavailable')
  const data = await response.json()
  if (typeof data.isLoggedIn !== 'boolean') throw Error('Unknown GOG session')
  return data.isLoggedIn ? data : null
}

function matches(user,expected) {
  if (expected.userId && user.userId) return String(user.userId) === String(expected.userId)
  if (expected.username) return user.username?.toLowerCase() === expected.username.toLowerCase()
  return false
}

async function openGogStore(win, destination, service, api, warn) {
  const session = win.webContents.session
  const account = service.getGogConnectionStatus()
  if (!account.connected) return win.loadURL(destination)
  let expected = {username:account.username}
  let user = await webUser(session).catch(()=>null)
  if (win.isDestroyed()) return
  if (!user || !expected.username) {
    // Use the library integration's existing, fixed GOG API endpoint. Never
    // attach credentials to page loads, redirects, or third-party requests.
    try {
      const credentials = await api.getCredentials({timeout:8000})
      if (credentials?.access_token && !win.isDestroyed()) {
        const profile = user ? await api.getUserData(credentials.access_token) : await api.getUserData(credentials.access_token,{
          getJsonImpl:async (url,token)=>{
            if (url !== 'https://embed.gog.com/userData.json') throw Error('Invalid GOG endpoint')
            const response = await session.fetch(url,{
              headers:{Authorization:'Bearer '+token},credentials:'include',
              redirect:'error',cache:'no-store',signal:AbortSignal.timeout(5000)
            })
            if (!response.ok) throw Error('GOG unavailable')
            return response.json()
          }
        })
        if (profile.userId || profile.username) expected=profile
        user = await webUser(session)
      }
    } catch { /* GOG can require an interactive web login. */ }
  }
  async function finish(identity) {
    if (win.isDestroyed()) return
    if (!matches(identity,expected)) {
      await warn(win)
      if (!win.isDestroyed()) await win.loadURL(signInURL)
      return
    }
    await session.cookies.flushStore().catch(()=>{})
    if (!win.isDestroyed()) await win.loadURL(destination)
  }
  if (win.isDestroyed()) return
  if (user) return finish(user)
  // GOG's account page invokes the website's own login (including 2FA).
  // Do not interrupt login, or navigate away after the user cancels it.
  await win.loadURL(signInURL)
  if (win.isDestroyed()) return
  const deadline = Date.now()+5*60*1000
  let timer
  const check = async () => {
    if (win.isDestroyed() || Date.now()>deadline) return
    const signedIn = await webUser(session).catch(()=>null)
    if (win.isDestroyed()) return
    if (signedIn) {
      await finish(signedIn).catch(()=>{})
      return
    }
    timer=setTimeout(check,3000)
  }
  win.once('closed',()=>clearTimeout(timer))
  timer=setTimeout(check,2000)
}
module.exports={openGogStore,webUser,matches}
