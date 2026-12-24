// Opportunistic updates must not remove owned games on a partial response.
function createRefresh({providers,busy,changed,record,now=Date.now,count}) {
  const last = new Map()
  let running
  async function check() {
    for (const [name,provider] of Object.entries(providers)) {
      if (busy()) return
      if (now()-(last.get(name) ?? -Infinity)<30000) continue
      last.set(name,now())
      try {
        const before=count?.(name)
        const result = await provider()
        if (!result) continue
        record(name,{success:true,gameCount:result.found ?? result.total})
        if (result.added || count?.(name)>before) changed(name)
      } catch {
        record(name,{success:false,error:'Library check failed. Will retry automatically.'})
      }
    }
  }
  return () => running ??= check().finally(()=>{running=null})
}
module.exports={createRefresh}
