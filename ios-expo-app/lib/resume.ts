import * as FS from 'expo-file-system';
import * as Picker from 'expo-document-picker';
import { approvedHost } from './automation';

const path=FS.documentDirectory+'sai-external-resume.pdf';
const max=3*1024*1024;
export async function resumeSize() {
  const info=await FS.getInfoAsync(path);
  return info.exists ? info.size : 0;
}
export async function removeResume() { await FS.deleteAsync(path,{idempotent:true}); }
export async function pickResume() {
  const result=await Picker.getDocumentAsync({type:'application/pdf',copyToCacheDirectory:true,multiple:false});
  if(result.canceled) return;
  const uri=result.assets[0].uri;
  try {
    const info=await FS.getInfoAsync(uri);
    if(!info.exists || !info.size || info.size>max) throw new Error('اختر ملف PDF حجمه حتى ٣ ميغابايت');
    const header=await FS.readAsStringAsync(uri,{encoding:FS.EncodingType.Base64,position:0,length:5});
    if(header!=='JVBERi0=') throw new Error('بداية الملف لا تطابق صيغة PDF');
    await FS.copyAsync({from:uri,to:path});
  } finally {
    if(FS.cacheDirectory && uri.startsWith(FS.cacheDirectory)) await FS.deleteAsync(uri,{idempotent:true}).catch(()=>{});
  }
}
export async function resumeForSite(url:string,hosts:string,dry:boolean) {
  if(dry || !approvedHost(url,hosts)) return '';
  const size=await resumeSize();
  if(!size || size>max) return '';
  return FS.readAsStringAsync(path,{encoding:FS.EncodingType.Base64});
}
