import assert from 'node:assert/strict';
import {estimateContact} from '../shared/estimate-contact';
assert.deepEqual(estimateContact({name:'  Jane Doe ',phone:' +254 712 345 678 '}),{name:'Jane Doe',phone:'+254 712 345 678'});
assert.equal(estimateContact({name:'Customer',phone:'0712345678'}).phone,'0712345678');
for(const input of [{},{name:'   ',phone:'0712345678'},{name:'Jane'},{name:'Jane',phone:'abcdefghi'},{name:'Jane',phone:'123'},{name:'Jane',phone:'0712345678 ext 3'},{name:'Jane',phone:'1234567890123456'},{name:'x'.repeat(101),phone:'0712345678'}])assert.throws(()=>estimateContact(input));
console.log('PASS: PDF download requires a name and valid phone, trims details, and rejects incomplete or invalid input.');
