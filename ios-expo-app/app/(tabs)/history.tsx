import {dailyReport,todayDateString} from '@/db/client';
import React, { useMemo, useState } from 'react';
import {
  FlatList, Share, Modal, ScrollView,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import type { ApplicationRow, ApplicationStatus } from '@/db/schema';
import { exportApplicationsCsv } from '@/lib/csvExport';
import { useRunContext } from '@/lib/RunContext';

type HistoryFilter = 'all' | 'applied' | 'dry_run' | 'attention';

const STATUS_META: Record<
  ApplicationStatus,
  { label: string; color: string; bg: string }
> = {
  applied: { label: 'تم التقديم', color: '#065f46', bg: '#ecfdf5' },
  dry_run: { label: 'تجربة ناجحة', color: '#92400e', bg: '#fffbeb' },
  manual_required: { label: 'تخطي سابق', color: '#9a3412', bg: '#fff7ed' },
  skipped: { label: 'تم التخطي', color: '#475569', bg: '#f1f5f9' },
  failed: { label: 'فشل', color: '#9f1239', bg: '#fff1f2' },
};

export default function HistoryScreen() {
  const { t } = useTranslation();
  const { todayStats, settings, history, retrySingleJob, openJobManually, phase } = useRunContext();
  const [report,setReport]=useState<string[][]>([]);
  function openReport(){
    const m=dailyReport();
    setReport([
      ['إعلانات ظهرت قبل إزالة التكرار',m.found],['مكرر أو مؤجل في دفعات مكتملة',m.duplicates],
      ['شركات مستبعدة من النتائج',m.excluded],['محاولات فعلية في الدفعات',m.opened],
      ['طلبات مؤكدة اليوم',todayStats.applied],['تجارب ناجحة',todayStats.dryRun],
      ['إرسال دون تأكيد',m.unknown],['تعذر التحقق أو طلب الرمز',m.otp],
      ['ضغط على الموقع أو مهلة انتظار',m.busy],['انتهاء مهلة الخطوة',m.timeout],
      ['حقول مرفوضة',m.rejected],['محاولات استعادة النموذج',m.recovery],['تعذر قراءة لوحة شركة',m.feedErrors]
    ].map(([label,value])=>[String(label),String(value||0)]));
  }
  const [filter, setFilter] = useState<HistoryFilter>('all');
  const [exportNote, setExportNote] = useState<string | null>(null);

  const isRunning =
    phase === 'searching' ||
    phase === 'processing' ||
    phase === 'waiting_delay';

  const filtered = useMemo(() => {
    return history.filter((row) => {
      if (filter === 'all') return true;
      if (filter === 'applied') return row.status === 'applied';
      if (filter === 'dry_run') return row.status === 'dry_run';
      return (
        row.status === 'failed' ||
        row.status === 'manual_required' ||
        row.status === 'skipped'
      );
    });
  }, [filter, history]);

  const handleExport = async () => {
    if (history.length === 0) {
      setExportNote('لا توجد سجلات لتصديرها حالياً.');
      return;
    }
    try {
      const res = await exportApplicationsCsv(history);
      setExportNote(
        res.shared
          ? 'تم فتح نافذة مشاركة ملف CSV.'
          : 'تم حفظ ملف CSV داخل الجهاز.'
      );
    } catch {
      setExportNote('تعذر تصدير ملف CSV حالياً.');
    }
  };

  const renderItem = ({ item }: { item: ApplicationRow }) => {
    const meta = STATUS_META[item.status] ?? STATUS_META.skipped;
    const canRetry = item.status !== 'applied' && !isRunning && !history.some(
      row => row.jobExternalId === item.jobExternalId && row.status === 'applied'
    );

    return (
      <View style={styles.card}>
        <View style={styles.cardTop}>
          <Text style={[styles.statusText, { color: meta.color, backgroundColor: meta.bg }]}>
            {meta.label}
          </Text>
          <Text style={styles.dateText}>{item.appliedDate}</Text>
        </View>

        <Text style={styles.jobTitle}>{item.title}</Text>
        <Text style={styles.companyText}>
          {item.company} · {item.city}
        </Text>

        {item.reason ? (
          <Text style={styles.reasonText}>{item.reason}</Text>
        ) : null}

        {canRetry && (
          <View style={styles.cardActions}>
            <Pressable
              onPress={() => retrySingleJob(item)}
              style={styles.retryButton}
            >
              <Text style={styles.retryButtonText}>{settings.dryRunMode ? 'إعادة التجربة' : 'إعادة التقديم الفعلي'}</Text>
            </Pressable>

            {item.jobUrl ? (
              <Pressable
                onPress={() => openJobManually(item.jobUrl)}
                style={styles.openButton}
              >
                <Text style={styles.openButtonText}>افتح الوظيفة</Text>
              </Pressable>
            ) : null}
          </View>
        )}
      </View>
    );
  };

  return (
    <View style={styles.screen}>
      <Pressable onPress={openReport} style={{backgroundColor:'#075985',margin:12,borderRadius:14,padding:15}}>
        <Text style={{textAlign:'center',color:'white',fontWeight:'700'}}>تقرير اليوم والتشخيص  ·  {todayStats.applied} طلب مؤكّد</Text>
      </Pressable>
      <Modal visible={report.length>0} animationType="slide" presentationStyle="pageSheet" onRequestClose={()=>setReport([])}>
        <ScrollView contentContainerStyle={{padding:22,paddingBottom:48}}>
          <Pressable onPress={()=>setReport([])}><Text style={{color:'#075985',paddingVertical:12}}>إغلاق</Text></Pressable>
          <Text style={{fontSize:24,fontWeight:'800',textAlign:'right'}}>تقرير سعي اليومي</Text>
          <Text style={{color:'#475569',textAlign:'right',marginVertical:12}}>{todayDateString()} · تشمل مؤشرات التشخيص وضع التجربة وقد تتداخل أسباب التعثر.</Text>
          {report.map(([label,n])=><View key={label} style={{flexDirection:'row-reverse',paddingVertical:14,borderBottomWidth:1,borderColor:'#e2e8f0'}}>
            <Text style={{flex:1,textAlign:'right',fontSize:15}}>{label}</Text>
            <Text style={{fontSize:18,fontWeight:'700',color:'#047857'}}>{n}</Text>
          </View>)}
          <Pressable style={{backgroundColor:'#047857',padding:16,borderRadius:12,marginTop:18}} onPress={()=>Share.share({message:['سعي · '+todayDateString(),...report.map(r=>r.join(' — '))].join('\n')}).catch(()=>setExportNote('تعذرت مشاركة التقرير'))}>
            <Text style={{textAlign:'center',color:'white',fontWeight:'700'}}>مشاركة الأرقام فقط دون بيانات شخصية</Text>
          </Pressable>
        </ScrollView>
      </Modal>
      {/* Top Filter & Export Bar */}
      <View style={styles.toolbar}>
        <View style={styles.filterRow}>
          {(
            [
              { id: 'all', label: 'الكل' },
              { id: 'applied', label: 'قدّم' },
              { id: 'dry_run', label: 'تجربة' },
              { id: 'attention', label: 'فشل / تخطّى' },
            ] as const
          ).map((f) => {
            const active = filter === f.id;
            return (
              <Pressable
                key={f.id}
                onPress={() => setFilter(f.id)}
                style={[styles.filterBtn, active && styles.filterBtnActive]}
              >
                <Text
                  style={[
                    styles.filterText,
                    active && styles.filterTextActive,
                  ]}
                >
                  {f.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Pressable onPress={handleExport} style={styles.exportButton}>
          <Text style={styles.exportButtonText}>
            {t('history.exportCsv')} ({history.length})
          </Text>
        </Pressable>

        {exportNote ? (
          <Text style={styles.exportNote}>{exportNote}</Text>
        ) : null}
      </View>

      <FlatList
        data={filtered}
        keyExtractor={(item) => String(item.id)}
        renderItem={renderItem}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          <View style={styles.emptyCard}>
            <Text style={styles.emptyText}>{t('history.empty')}</Text>
          </View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#f8fafc',
  },
  toolbar: {
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
    padding: 12,
    gap: 10,
  },
  filterRow: {
    flexDirection: 'row',
    gap: 6,
  },
  filterBtn: {
    flex: 1,
    minHeight: 38,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    backgroundColor: '#f8fafc',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  filterBtnActive: {
    backgroundColor: '#0f172a',
    borderColor: '#0f172a',
  },
  filterText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
  },
  filterTextActive: {
    color: '#ffffff',
  },
  exportButton: {
    minHeight: 42,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#059669',
    backgroundColor: '#ecfdf5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  exportButtonText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#065f46',
  },
  exportNote: {
    fontSize: 12,
    color: '#475569',
    textAlign: 'right',
  },
  listContent: {
    padding: 14,
    gap: 10,
  },
  card: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 14,
    padding: 14,
    gap: 6,
  },
  cardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  statusText: {
    fontSize: 11,
    fontWeight: '700',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    overflow: 'hidden',
  },
  dateText: {
    fontSize: 12,
    color: '#64748b',
    fontVariant: ['tabular-nums'],
  },
  jobTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0f172a',
    textAlign: 'right',
  },
  companyText: {
    fontSize: 13,
    color: '#475569',
    textAlign: 'right',
  },
  reasonText: {
    fontSize: 12,
    color: '#64748b',
    textAlign: 'right',
    lineHeight: 19,
    backgroundColor: '#f8fafc',
    borderRadius: 8,
    padding: 8,
  },
  cardActions: {
    flexDirection: 'row',
    justifyContent: 'flex-start',
    gap: 8,
    marginTop: 4,
  },
  retryButton: {
    minHeight: 38,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: '#0f172a',
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryButtonText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  openButton: {
    minHeight: 38,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#059669',
    backgroundColor: '#ecfdf5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  openButtonText: {
    color: '#065f46',
    fontSize: 12,
    fontWeight: '700',
  },
  emptyCard: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 14,
    padding: 22,
  },
  emptyText: {
    fontSize: 14,
    color: '#64748b',
    textAlign: 'center',
    lineHeight: 22,
  },
});
