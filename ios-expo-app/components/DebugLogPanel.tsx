import React, { useRef, useSyncExternalStore } from 'react';
import { Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { clearDebugLog, formatDebugLog, getDebugEntries, subscribeDebugLog } from '@/lib/debugLog';

export function DebugLogPanel() {
  const entries = useSyncExternalStore(subscribeDebugLog, getDebugEntries);
  const scrollRef = useRef<ScrollView | null>(null);

  return (
    <View style={styles.panel}>
      <View style={styles.row}>
        <Pressable onPress={() => Share.share({ message: formatDebugLog() })}>
          <Text style={styles.button}>مشاركة / نسخ</Text>
        </Pressable>
        <Pressable onPress={clearDebugLog}>
          <Text style={styles.button}>مسح</Text>
        </Pressable>
      </View>
      <ScrollView
        ref={scrollRef}
        onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: false })}
      >
        {entries.map((e, i) => (
          <Text key={i} style={styles.line} selectable>
            {`${e.time} [${e.tag}] ${e.message}`}
          </Text>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { height: 220, backgroundColor: '#0f172a', padding: 8 },
  row: { flexDirection: 'row', gap: 16, marginBottom: 6 },
  button: { color: '#34d399', fontSize: 12, fontWeight: '700' },
  line: { color: '#e2e8f0', fontSize: 10, textAlign: 'left', writingDirection: 'ltr' },
});
