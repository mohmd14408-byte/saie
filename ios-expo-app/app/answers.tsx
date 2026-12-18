import React,{useState} from 'react';
import {Alert,FlatList,Pressable,Text,TextInput,View,StyleSheet,KeyboardAvoidingView} from 'react-native';
import {Stack} from 'expo-router';
import {bankRows,writeBank,forgetAnswer,type BankRow} from '@/db/client';
import {validateAnswer,type FormFieldKind} from '@/lib/formAgentClient';

function Entry({row,refresh}:{row:BankRow;refresh:()=>void}) {
  const [value,setValue]=useState(row.answer);
  const options:string[]=JSON.parse(row.choices);
  function save(){
    const result=validateAnswer({id:'bank',label:row.question,kind:row.kind as FormFieldKind,required:true,options},{value,canAnswer:true});
    if(!result.canAnswer) return Alert.alert('راجع الإجابة',result.skipReason);
    try{writeBank({...row,answer:result.value,source:'user'});refresh();}
    catch{Alert.alert('تعذر حفظ الإجابة');}
  }
  return <View style={s.card}>
    <Text style={s.tag}>{row.source==='user'?'إجابتك':row.source==='groq'?'تعلّمها من Groq':'تحتاج إجابة'}</Text>
    <Text style={s.heading}>{row.question}</Text>
    {!!row.context && <Text style={s.detail}>{row.context}</Text>}
    {!!JSON.parse(row.key)[3] && <Text style={s.detail}>{JSON.parse(row.key)[3]}</Text>}
    {options.length?options.map((opt,i)=><Pressable key={i} onPress={()=>setValue(opt)} style={[s.input,opt===value&&s.selected]}>
      <Text style={s.option}>{opt}</Text></Pressable>):<TextInput value={value} onChangeText={setValue} style={s.input}
        multiline={row.kind!=='number'} keyboardType={row.kind==='number'?'decimal-pad':'default'}
        placeholder="اكتب إجابة دقيقة تصلح لإعادة الاستخدام" />}
    <View style={{flexDirection:'row',gap:20,alignItems:'center'}}>
      <Pressable onPress={save} style={s.button}><Text style={s.white}>حفظ إجابتي</Text></Pressable>
      <Pressable onPress={()=>Alert.alert('حذف السؤال والإجابة؟','قد يظهر السؤال مجددًا في دفعة أخرى.',[
        {text:'إلغاء',style:'cancel'},{text:'حذف',style:'destructive',onPress:()=>{
          try{forgetAnswer(row.key);refresh();}catch{Alert.alert('تعذر الحذف');}
        }}])}><Text style={{color:'#b91c1c'}}>حذف</Text></Pressable>
    </View>
  </View>;
}
export default function Answers(){
  const [rows,setRows]=useState(bankRows);
  const [q,filter]=useState('');
  const [pending,toggle]=useState(false);
  return <KeyboardAvoidingView behavior="padding" style={{flex:1,backgroundColor:'#F1F5F9'}}>
    <Stack.Screen options={{headerShown:true,title:'بنك الإجابات',headerBackTitle:'الإعدادات'}}/>
    <FlatList keyboardShouldPersistTaps="handled" contentContainerStyle={{padding:16,gap:12,paddingBottom:80}}
      ListHeaderComponent={<View style={{gap:10}}>
        <Text style={s.detail}>تُحفظ الإجابات محليًا. تُستخدم بيانات ملفك أولًا. راجع الإجابات قبل تشغيل الدفعة، ولا تكتب كلمات مرور أو رموز تحقق.</Text>
        <TextInput style={s.input} value={q} onChangeText={filter} placeholder="البحث في الأسئلة"/>
        <Pressable onPress={()=>toggle(!pending)}><Text style={s.tag}>{pending?'عرض الكل':'عرض الناقص فقط'} · {rows.filter(r=>!r.answer).length} بلا إجابة</Text></Pressable>
      </View>}
      data={rows.filter(r=>(!pending || !r.answer)&&r.question.toLowerCase().includes(q.toLowerCase().trim()))}
      keyExtractor={r=>r.key}
      ListEmptyComponent={<Text style={s.detail}>ما فيه أسئلة مطابقة حاليًا.</Text>}
      renderItem={({item})=><Entry row={item} refresh={()=>setRows(bankRows())}/>}/>
  </KeyboardAvoidingView>;
}
const s=StyleSheet.create({
  card:{borderRadius:18,padding:16,gap:12,backgroundColor:'white'},
  detail:{color:'#475569',textAlign:'right',lineHeight:22},
  heading:{color:'#0f172a',fontSize:17,fontWeight:'700',textAlign:'right'},
  option:{color:'#0f172a',textAlign:'right'},
  input:{borderColor:'#cbd5e1',borderWidth:1,padding:12,minHeight:46,borderRadius:12,backgroundColor:'white',textAlign:'right',color:'#0f172a'},
  selected:{backgroundColor:'#d1fae5',borderColor:'#059669'},
  tag:{color:'#047857',fontWeight:'700',textAlign:'right'},
  button:{backgroundColor:'#075985',borderRadius:12,padding:12,flex:1},
  white:{color:'white',textAlign:'center',fontWeight:'700'}
});
