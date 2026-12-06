import * as Location from 'expo-location';

import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import Animated, { FadeOut, LinearTransition } from 'react-native-reanimated';

import { INK, Section } from '@/components/activity/Parts';
import { FrostPage } from '@/components/frost/FrostPage';
import { Button, EmptyState, Enter, ErrorState, IconButton, InlineMessage, Sheet, Skeleton, SkeletonOut, Slider, Text, TextField } from '@/components/ui';
import { Hairline, Well, useVaultType } from '@/components/vault/VaultUi';
import { useCreatePrivacyZone, useDeletePrivacyZone, usePrivacyZones } from '@/features/me/queries';
import { errorMessage } from '@/lib/api';
import { useTheme } from '@/theme';

function AddZoneSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const t = useTheme();
  const create = useCreatePrivacyZone();
  const [label, setLabel] = useState('Home');
  const [radius, setRadius] = useState(300);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const add = async () => {
    setError(null);
    if (!label.trim()) {
      setError('Give the zone a name, e.g. Home or Work.');
      return;
    }
    setLocating(true);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') {
        setError('Location access is needed to place a zone at where you are now.');
        return;
      }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      create.mutate(
        { label: label.trim().slice(0, 60), lat: pos.coords.latitude, lng: pos.coords.longitude, radiusM: radius },
        {
          onSuccess: () => {
            onClose();
            setLabel('Home');
          },
          onError: (e) => setError(errorMessage(e)),
        },
      );
    } catch (e) {
      setError(`Couldn't get your location: ${errorMessage(e)}`);
    } finally {
      setLocating(false);
    }
  };

  return (
    <Sheet visible={visible} onClose={onClose} title="Add privacy zone">
      <View style={{ gap: t.space[3] }}>
        <Text style={{ fontFamily: t.font.family.regular, fontSize: 15, lineHeight: 22, color: INK.body }}>The zone is centred on where you are right now. Stand at home (or work) before adding it.</Text>
        <TextField label="Name" value={label} onChangeText={setLabel} maxLength={60} />
        <Slider label="Radius" value={radius} min={100} max={1000} step={50} onChange={setRadius} format={(v) => `${v} m`} />
        {error ? <InlineMessage text={error} /> : null}
        <Button label={locating ? 'Finding your location…' : create.isPending ? 'Adding…' : 'Add zone at my current location'} icon="pin" loading={locating || create.isPending} onPress={() => void add()} />
      </View>
    </Sheet>
  );
}

export default function PrivacyZones() {
  const type = useVaultType();
  const q = usePrivacyZones();
  const del = useDeletePrivacyZone();
  const [adding, setAdding] = useState(false);
  const zones = q.data ?? [];

  return (
    <FrostPage title="Privacy zones" fallback="/settings" footer={<Button label="Add a zone" icon="plus" size="lg" onPress={() => setAdding(true)} />} contentStyle={{ gap: 32 }} onRefresh={() => q.refetch()}>
      <Enter>
        <View style={{ gap: 12 }}>
          <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
            <Well icon="pin" tone="social" />
            <View style={{ flex: 1, gap: 2 }}>
              <Text accessibilityRole="header" style={type.pageTitle}>
                Hide where you live or work
              </Text>
              <Text style={type.meta}>Your own stats still use the full route.</Text>
            </View>
          </View>
          <Text style={[type.body, { paddingHorizontal: 2 }]}>Routes that start or end inside a zone are trimmed on your public map, so others can&apos;t see exactly where you live or work.</Text>
        </View>
      </Enter>
      {q.isLoading ? (
        <SkeletonOut style={{ gap: 22 }} accessible accessibilityRole="progressbar" accessibilityLabel="Loading privacy zones">
          {[0, 1].map((i) => (
            <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
              <Skeleton width={42} height={42} radius={21} />
              <View style={{ flex: 1, gap: 8 }}>
                <Skeleton width="40%" height={16} />
                <Skeleton width="25%" height={13} />
              </View>
            </View>
          ))}
        </SkeletonOut>
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : zones.length === 0 ? (
        <EmptyState icon="pin" title="No privacy zones" body="Add one around your home or workplace. It's centred on where you stand when you add it." />
      ) : (
        <Enter index={1}>
          <Section title="Your zones" style={{ gap: 6 }}>
            {zones.map((z, i) => (
              <Animated.View key={z.id} exiting={FadeOut.duration(200)} layout={LinearTransition}>
                {i ? <Hairline inset={56} /> : null}
                <View style={styles.zone}>
                <Well icon="pin" tone="social" size={42} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text numberOfLines={1} style={type.rowTitle}>
                    {z.label}
                  </Text>
                  <Text style={type.meta}>{z.radiusM} m radius</Text>
                </View>
                <IconButton
                  icon="trash"
                  size={19}
                  accessibilityLabel={`Delete ${z.label} zone`}
                  color={INK.muted}
                  onPress={() =>
                    Alert.alert(`Delete "${z.label}"?`, 'Future and past routes will no longer be trimmed around this place.', [
                      { text: 'Cancel', style: 'cancel' },
                      { text: 'Delete', style: 'destructive', onPress: () => del.mutate(z.id, { onError: (e) => Alert.alert("Couldn't delete", errorMessage(e)) }) },
                    ])
                  }
                />
                </View>
              </Animated.View>
            ))}
          </Section>
        </Enter>
      )}
      <AddZoneSheet visible={adding} onClose={() => setAdding(false)} />
    </FrostPage>
  );
}

const styles = StyleSheet.create({
  zone: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 68, paddingVertical: 10 },
});
