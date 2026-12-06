// App entry. The background location task must be defined before anything
// else runs: when Android relaunches FitCraft in the background for a location
// update, no screen loads, and an undefined task would be unregistered.
import './src/features/record/locationTask';
import 'expo-router/entry';
