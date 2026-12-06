import { Tabs } from 'expo-router';
import { View } from 'react-native';

import { TabBar } from '@/components/TabBar';

/**
 * The five app sections. Home holds the four swipeable pages (Feed, Activity,
 * Market, News); Record, Today, the Vault and Me open from inside Home.
 */
export default function TabsLayout() {
  return (
    <View style={{ flex: 1 }}>
      <Tabs tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false, animation: 'shift' }}>
        <Tabs.Screen name="index" options={{ title: 'Home' }} />
        <Tabs.Screen name="challenges" options={{ title: 'Challenges' }} />
        <Tabs.Screen name="explore" options={{ title: 'Explore' }} />
        <Tabs.Screen name="clubs" options={{ title: 'Clubs' }} />
        <Tabs.Screen name="share" options={{ title: 'Share' }} />
      </Tabs>
    </View>
  );
}
