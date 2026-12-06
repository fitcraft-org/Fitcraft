import { SPORT_CATEGORIES, SPORT_CATEGORY_LABEL, SPORT_INFO, SPORTS, type Sport } from '@fitcraft/shared';
import { useMemo, useState } from 'react';
import { Platform, TextInput, View, type TextStyle } from 'react-native';

import { TONE } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { FrostSheet } from '@/components/share/Sheets';
import { PressableScale, Text } from '@/components/ui';
import { SPORT_ICON } from '@/lib/sports';
import { useTheme } from '@/theme';

import { INK } from './Parts';

const noWebOutline: TextStyle | undefined = Platform.OS === 'web' ? ({ outlineStyle: 'none' } as unknown as TextStyle) : undefined;

const SPEED: readonly Sport[] = ['ride', 'skating', 'wheelchair'];

/** How a sport is recorded, in a few words. */
function howItRecords(s: Sport) {
  const i = SPORT_INFO[s];
  if (s === 'open_water_swim') return 'GPS route and pace per 100 m';
  if (i.gps) return SPEED.includes(s) ? 'GPS route, speed and splits' : 'GPS route, pace and splits';
  if (i.distance) return 'Timer, distance from you or your machine';
  return 'Timer and heart rate';
}

/** Every sport FitCraft records, grouped and searchable. Picking one starts it. */
export function AllSportsSheet({ visible, onClose, onPick }: { visible: boolean; onClose: () => void; onPick: (s: Sport) => void }) {
  const t = useTheme();
  const [q, setQ] = useState('');
  const groups = useMemo(() => {
    const term = q.trim().toLowerCase();
    return SPORT_CATEGORIES.map((cat) => ({
      cat,
      sports: SPORTS.filter((s) => SPORT_INFO[s].category === cat && (!term || SPORT_INFO[s].label.toLowerCase().includes(term))),
    })).filter((g) => g.sports.length);
  }, [q]);

  return (
    <FrostSheet visible={visible} onClose={onClose} title={`All ${SPORTS.length} sports`}>
      <View style={{ gap: 24 }}>
        <View style={{ height: 48, borderRadius: 23, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' }}>
          <Icon name="search" size={17} color={INK.muted} />
          <TextInput
            value={q}
            onChangeText={setQ}
            placeholder="Search sports"
            placeholderTextColor={INK.faint}
            accessibilityLabel="Search sports"
            style={[{ flex: 1, fontSize: 15, fontFamily: t.font.family.regular, color: INK.title, position: 'relative', zIndex: 1 }, noWebOutline]}
          />
        </View>
        {groups.map((g) => (
          <View key={g.cat} style={{ gap: 6 }}>
            <Text accessibilityRole="header" style={{ marginLeft: 4, fontSize: 15, lineHeight: 20, fontFamily: t.font.family.semibold, color: INK.title }}>
              {SPORT_CATEGORY_LABEL[g.cat]}
            </Text>
            {g.sports.map((s) => (
              <PressableScale
                key={s}
                accessibilityRole="button"
                accessibilityLabel={`${SPORT_INFO[s].label}. ${howItRecords(s)}. Start`}
                onPress={() => onPick(s)}
                scaleTo={0.98}
                haptic="selection"
                style={{ minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 4 }}
              >
                <View style={{ width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: TONE.move.soft }}>
                  <Icon name={SPORT_ICON[s]} size={19} color={TONE.move.ink} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text numberOfLines={1} style={{ fontSize: 16, lineHeight: 21, fontFamily: t.font.family.medium, color: INK.title }}>
                    {SPORT_INFO[s].label}
                  </Text>
                  <Text numberOfLines={1} style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.meta, color: INK.meta }}>
                    {howItRecords(s)}
                  </Text>
                </View>
                <Icon name="chevronRight" size={16} color={INK.faint} />
              </PressableScale>
            ))}
          </View>
        ))}
        {!groups.length ? <Text style={{ color: INK.muted, fontSize: 15, lineHeight: 21 }}>No sport by that name. "Other" records anything else.</Text> : null}
      </View>
    </FrostSheet>
  );
}
