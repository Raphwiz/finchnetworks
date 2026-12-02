export function estimateContact(value:{name?:unknown;phone?:unknown}){
 const name=typeof value.name==='string'?value.name.trim():'';
 const phone=typeof value.phone==='string'?value.phone.trim():'';
 if(!name||name.length>100)throw new Error('Enter your name before downloading the estimate.');
 const digits=phone.replace(/[^0-9]/g,'');
 if(!/^\+?[0-9 ()-]{7,30}$/.test(phone)||digits.length<7||digits.length>15)throw new Error('Enter a valid phone or WhatsApp number before downloading the estimate.');
 return {name,phone};
}
