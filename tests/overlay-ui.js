let command, toggles = 0, polls = 0
window.gamePanel = {
  listen(handler) { command = handler; return () => { command = null } },
  async action(name) {
    if (name === 'metrics') {
      polls++
      return { cpu: 43, gpu: null, cpuTemp: 68, gpuTemp: null, ram: {used: 3.2, total: 15.5} }
    }
    if (name === 'hud') { toggles++; return true }
    return { game: { title: 'Test game', started: Date.now(), monitor: true },
      audio: { network:['ethernet'], volume:50, gain:40, outputs:[{active:true, label:'Speakers'}] } }
  }
}
window.addEventListener('load', () => setTimeout(() => {
  const main = document.querySelector('.game-panel')
  const values = [...document.querySelectorAll('.sensor-grid strong')].map(x => x.textContent)
  if (values.join(' ') !== '43% — 3.2 GiB' || polls < 2) throw Error('Live readings')
  main.style.width = '384px'
  if (main.scrollHeight > 698 || main.scrollWidth > 384) throw Error('Panel overflow')
  command('down')
  command('select')
  command('down')
  if (toggles !== 1 || document.activeElement.dataset.control !== 'volume') throw Error('Controller navigation')
  document.title = 'PASS in-game overlay'
}, 1800))
