// Tones are synthesized locally after an explicit user gesture.
export class Score {
  private ctx?:AudioContext
  private master?:GainNode
  private pad?:GainNode
  private enabled=false
  private last=0
  toggle(){
    if(!this.ctx) {
      const ctx=this.ctx=new AudioContext()
      this.master=ctx.createGain()
      this.master.gain.value=0
      this.master.connect(ctx.destination)
      const pad=this.pad=ctx.createGain()
      pad.gain.value=.09
      pad.connect(this.master)
      for(const hz of [55,82.41,110.17,164.84,220]){
        const osc=ctx.createOscillator()
        osc.frequency.value=hz
        const amp=ctx.createGain()
        amp.gain.value=8/hz
        osc.connect(amp).connect(pad);osc.start()
        const lfo=ctx.createOscillator(),amount=ctx.createGain()
        lfo.frequency.value=hz/1450
        amount.gain.value=5/hz
        lfo.connect(amount).connect(amp.gain);lfo.start()
      }
    }
    void this.ctx.resume()
    this.enabled=!this.enabled
    this.master!.gain.setTargetAtTime(this.enabled?.65:0,this.ctx.currentTime,.16)
    if(this.enabled)this.chord()
    return this.enabled
  }
  visible(show:boolean) {
    if(this.enabled && this.ctx) {
      if(show)void this.ctx.resume()
      else void this.ctx.suspend()
    }
  }
  private tone(frequency:number,life:number,amplitude:number,delay=0,end=frequency){
    if(!this.ctx||!this.enabled)return
    const ctx=this.ctx,t=ctx.currentTime+delay
    const osc=ctx.createOscillator(),amp=ctx.createGain()
    osc.frequency.setValueAtTime(frequency,t)
    osc.frequency.exponentialRampToValueAtTime(end,t+life*.8)
    amp.gain.setValueAtTime(0,t)
    amp.gain.linearRampToValueAtTime(amplitude,t+Math.min(.03,life*.14))
    amp.gain.exponentialRampToValueAtTime(.00001,t+life)
    osc.connect(amp).connect(this.master!)
    osc.start(t);osc.stop(t+life)
  }
  step(i:number){
    if(!this.enabled||performance.now()-this.last<170)return
    this.last=performance.now()
    this.tone([440,554.37,659.25,830.61,987.77][i%5],.38,.044)
  }
  fault(){this.tone(178,1.8,.24,0,38);this.tone(754,.4,.038,0,85)}
  chord(){[220,329.63,440,554.37,659.25].forEach((f,i)=>this.tone(f,2,.09/(1+i*.3),i*.104))}
  dispose(){void this.ctx?.close()}
}
