export const syntheticInput = `(()=>{
    window.statusData={count:0,closes:0,live:0};
    const LiveContext=AudioContext, close=AudioContext.prototype.close;
    let source;
    if(window.sharedTone){
      statusData.created=0;
      window.AudioContext=class extends LiveContext{
        constructor(options){super(options);statusData.created++}
      };
      window.releaseTone=async()=>{await source?.close();source=undefined};
    }
    AudioContext.prototype.close=function(){statusData.closes++;return close.call(this)};
    navigator.mediaDevices.getUserMedia=async()=>{
      const ac=source??new LiveContext({sampleRate:16000,sinkId:{type:"none"}}), tone=ac.createOscillator(), dest=ac.createMediaStreamDestination();
      if(window.sharedTone)source=ac;
      tone.connect(dest);tone.start();await ac.resume();
      statusData.count++;statusData.live++;
      const track=dest.stream.getAudioTracks()[0],end=track.stop.bind(track);
      track.stop=()=>{end();tone.stop();if(source)tone.disconnect();else ac.close();statusData.live--};
      return dest.stream;
    }
})()`;
