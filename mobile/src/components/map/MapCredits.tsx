import { MAP_SOURCES } from '@fitcraft/shared';
import { useState } from 'react';
import { Linking, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { INK } from '@/components/activity/Parts';
import { Hairline } from '@/components/record/Parts';
import { Icon } from '@/components/Icon';
import { Sheet, Text } from '@/components/ui';
import { useTheme } from '@/theme';

export type MapCredit = 'terrain' | 'routing';

interface Source {
  title: string;
  credit: string;
  licence: string;
  url: string;
}

const SOURCES: Record<'osm' | 'tiles' | MapCredit, Source> = {
  osm: { title: 'OpenStreetMap', credit: '© OpenStreetMap contributors', licence: 'Map data, Open Database Licence', url: 'https://www.openstreetmap.org/copyright' },
  tiles: { title: MAP_SOURCES.tiles.name, credit: MAP_SOURCES.tiles.attribution, licence: 'Free map tiles, no account needed', url: 'https://openfreemap.org' },
  terrain: { title: MAP_SOURCES.terrain.name, credit: MAP_SOURCES.terrain.attribution, licence: 'Elevation and 3D terrain, open data', url: 'https://registry.opendata.aws/terrain-tiles/' },
  routing: { title: MAP_SOURCES.routing.name, credit: MAP_SOURCES.routing.attribution, licence: 'Routes that follow real paths', url: 'https://valhalla.github.io/valhalla/' },
};

/**
 * The map's credits: a small info button on every map that opens the sources
 * it is drawn from, each linking to its licence.
 */
export function MapCredits({ credits = [], style }: { credits?: MapCredit[]; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  const list = [SOURCES.osm, SOURCES.tiles, ...credits.map((c) => SOURCES[c])];
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Map credits"
        accessibilityHint="Shows where the map, terrain and routes come from"
        onPress={() => setOpen(true)}
        hitSlop={8}
        style={[styles.hit, style]}
      >
        <View style={styles.dot}>
          <Icon name="info" size={15} color="#C8D3E0" />
        </View>
      </Pressable>
      <Sheet visible={open} onClose={() => setOpen(false)} title="Map credits">
        <View>
          {list.map((s, i) => (
            <View key={s.title}>
              {i ? <Hairline /> : null}
              <Pressable
                accessibilityRole="link"
                accessibilityLabel={`${s.title}. ${s.credit}. Opens ${s.url}`}
                onPress={() => void Linking.openURL(s.url)}
                style={{ minHeight: 64, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 12 }}
              >
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ fontSize: 16, lineHeight: 21, fontFamily: t.font.family.medium, color: INK.title }}>{s.title}</Text>
                  <Text style={{ fontSize: 14, lineHeight: 19, fontFamily: t.font.family.regular, color: INK.body }}>{s.credit}</Text>
                  <Text style={{ fontSize: 13, lineHeight: 18, fontFamily: t.font.family.regular, color: INK.meta }}>{s.licence}</Text>
                </View>
                <Icon name="arrowUpRight" size={16} color={INK.faint} />
              </Pressable>
            </View>
          ))}
        </View>
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  hit: { position: 'absolute', width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(20,21,25,0.72)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.14)' },
});
