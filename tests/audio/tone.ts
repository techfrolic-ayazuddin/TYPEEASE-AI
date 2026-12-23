export const syntheticInput = `(()=>{
    window.statusData={count:0,closes:0,live:0};
    const LiveContext=AudioContext, close=AudioContext.prototype.close;
    AudioContext.prototype.close=function(){statusData.closes++;return close.call(this)};
    navigator.mediaDevices.getUserMedia=async()=>{
      const ac=new LiveContext({sampleRate:16000,sinkId:{type:"none"}}), tone=ac.createOscillator(), dest=ac.createMediaStreamDestination();
      tone.connect(dest);tone.start();await ac.resume();
      statusData.count++;statusData.live++;
      const track=dest.stream.getAudioTracks()[0],end=track.stop.bind(track);
      track.stop=()=>{end();tone.stop();ac.close();statusData.live--};
      return dest.stream;
    }
})()`;
