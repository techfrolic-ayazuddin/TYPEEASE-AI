/** WPF's GIF encoder drops timing; attach standard GIF control extensions. */
import fs from 'node:fs';
const file=process.argv[2];
const b=fs.readFileSync(file);
if(b.subarray(0,6).toString()!=='GIF89a')throw Error('Expected GIF89a');
let p=13+((b[10]&128)?3*(1<<((b[10]&7)+1)):0);
const chunks=[b.subarray(0,p),Buffer.from([0x21,0xff,11]),Buffer.from('NETSCAPE2.0'),Buffer.from([3,1,0,0,0])];
let frames=0;
const blocks=()=>{while(true){const n=b[p++];if(!n)break;p+=n;if(p>b.length)throw Error('Truncated GIF');}};
while(p<b.length){
  const start=p,kind=b[p++];
  if(kind===0x3b){chunks.push(b.subarray(start,p));break;}
  if(kind===0x21){const label=b[p++];blocks();if(label!==0xf9 && !(label===0xff && b.subarray(start,p).includes(Buffer.from('NETSCAPE2.0')))) chunks.push(b.subarray(start,p));continue;}
  if(kind!==0x2c)throw Error('Invalid GIF block');
  const packed=b[p+8];p+=9;
  if(packed&128)p+=3*(1<<((packed&7)+1));
  p++;blocks();
  chunks.push(Buffer.from([0x21,0xf9,4,8,0x2c,1,0,0]),b.subarray(start,p));frames++;
}
if(frames<2)throw Error('Expected animated media');
fs.writeFileSync(file,Buffer.concat(chunks));
