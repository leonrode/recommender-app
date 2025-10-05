import { Audio } from 'expo-av';
import React, { useEffect, useRef, useState } from 'react';
import { Alert, Animated, Easing, StyleSheet, Text, TouchableOpacity, View } from 'react-native';


export default function HomeScreen() {
  const [isActive, setIsActive] = useState(false);
  const [hasPermission, setHasPermission] = useState(false);
  const [currentScale, setCurrentScale] = useState(1);
  const [isConnected, setIsConnected] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState('Disconnected');
  const [animationTime, setAnimationTime] = useState(0);
  const rotateValue = new Animated.Value(0);
  const recordingRef = useRef<Audio.Recording | null>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const animationIntervalRef = useRef<number | null>(null);

  // Request audio permissions on component mount
  useEffect(() => {
    requestAudioPermission();
    initializeWebSocket();
    
    // Start animation loop
    animationIntervalRef.current = setInterval(() => {
      setAnimationTime(Date.now());
    }, 50); // Update every 50ms for smooth animation
    
    return () => {
      stopAudioRecording();
      disconnectWebSocket();
      if (animationIntervalRef.current) {
        clearInterval(animationIntervalRef.current);
      }
    };
  }, []);

  const initializeWebSocket = () => {
    const webSocketURL = 'ws://10.253.143.247:3001';
    try {
      // Create a new WebSocket instance
      const socket = new WebSocket(webSocketURL);
      socketRef.current = socket;

      // Event handler for when the WebSocket connection is established
      socket.onopen = () => {
        console.log('WebSocket connected.');
        setIsConnected(true);
        setConnectionStatus('Connected');
        
        // Send client registration message
        const registerMessage = {
          type: 'register_client',
          client_type: 'phone',
          timestamp: Date.now(),
          capabilities: {
            audio_streaming: true,
            sample_rate: 16000,
            channels: 1,
            format: 'raw'
          }
        };
        
        socket.send(JSON.stringify(registerMessage));
        console.log('Sent client registration:', registerMessage);
      };

      // Event handler for when the WebSocket receives a message
      socket.onmessage = (event) => {
        try {
          // Parse the received message
          const data = JSON.parse(event.data);
          console.log('WebSocket message received:', data);
        } catch (error) {
          console.log('WebSocket message received (raw):', event.data);
        }
      };

      // Event handler for WebSocket errors
      socket.onerror = (error) => {
        console.error('WebSocket error:', error);
        setConnectionStatus('Connection Error');
      };

      // Event handler for when the WebSocket connection is closed
      socket.onclose = (event) => {
        console.log('WebSocket closed:', event.code, event.reason);
        setIsConnected(false);
        setConnectionStatus('Disconnected');
        socketRef.current = null;
      };

    } catch (error) {
      console.error('Failed to create WebSocket:', error);
      setConnectionStatus('Connection Failed');
    }
  };


  const disconnectWebSocket = () => {
    if (socketRef.current) {
      socketRef.current.close();
      socketRef.current = null;
      setIsConnected(false);
      setConnectionStatus('Disconnected');
    }
  };

  const requestAudioPermission = async () => {
    try {
      const { status } = await Audio.requestPermissionsAsync();
      if (status === 'granted') {
        setHasPermission(true);
        await Audio.setAudioModeAsync({
          allowsRecordingIOS: true,
          playsInSilentModeIOS: true,
        });
      } else {
        Alert.alert('Permission Required', 'Microphone permission is required for audio visualization');
      }
    } catch (error) {
      console.error('Error requesting audio permission:', error);
    }
  };

  const startAudioRecording = async () => {
    if (!hasPermission) return;

    try {
      // Create audio recording for streaming
      const audioRecording = new Audio.Recording();
      await audioRecording.prepareToRecordAsync({
        android: {
          extension: '.raw',
          outputFormat: Audio.AndroidOutputFormat.DEFAULT,
          audioEncoder: Audio.AndroidAudioEncoder.DEFAULT,
          sampleRate: 16000,
          numberOfChannels: 1,
          bitRate: 256000,
        },
        ios: {
          extension: '.raw',
          audioQuality: Audio.IOSAudioQuality.HIGH,
          sampleRate: 16000,
          numberOfChannels: 1,
          bitRate: 256000,
          linearPCMBitDepth: 16,
          linearPCMIsBigEndian: false,
          linearPCMIsFloat: false,
        },
        web: {
          mimeType: 'audio/wav',
          bitsPerSecond: 256000,
        },
      });
      await audioRecording.startAsync();
      recordingRef.current = audioRecording;

      // Start audio streaming interval
      const audioStreamInterval = setInterval(async () => {
        if (recordingRef.current && isConnected && socketRef.current) {
          try {
            // Stop current recording to get the file
            await recordingRef.current.stopAndUnloadAsync();
            
            // Get the URI of the recorded audio file
            const uri = recordingRef.current.getURI();
            
            if (uri) {
              // Read the actual audio file
              const response = await fetch(uri);
              const audioBlob = await response.blob();
              console.log('Audio blob:', audioBlob);
              
              // Convert blob to array buffer (React Native compatible)
              let audioArrayBuffer;
              if (audioBlob.arrayBuffer) {
                audioArrayBuffer = await audioBlob.arrayBuffer();
              } else {
                // Fallback for React Native
                const reader = new FileReader();
                audioArrayBuffer = await new Promise((resolve, reject) => {
                  reader.onload = () => resolve(reader.result);
                  reader.onerror = reject;
                  reader.readAsArrayBuffer(audioBlob);
                });
              }
              
              // Convert to base64 for transmission
              const base64Audio = btoa(String.fromCharCode(...new Uint8Array(audioArrayBuffer)));
              
              // Send real audio data
              const message = {
                type: 'audio_chunk',
                data: base64Audio,
                timestamp: Date.now(),
                sampleRate: 16000,
                channels: 1,
                size: audioArrayBuffer.byteLength,
                client_type: 'phone'
              };
              
              socketRef.current.send(JSON.stringify(message));
              console.log(`Sent real audio chunk: ${audioArrayBuffer.byteLength} bytes`);
            }
            
            // Start recording again for the next chunk
            const newRecording = new Audio.Recording();
            await newRecording.prepareToRecordAsync({
              android: {
                extension: '.raw',
                outputFormat: Audio.AndroidOutputFormat.DEFAULT,
                audioEncoder: Audio.AndroidAudioEncoder.DEFAULT,
                sampleRate: 16000,
                numberOfChannels: 1,
                bitRate: 256000,
              },
              ios: {
                extension: '.raw',
                audioQuality: Audio.IOSAudioQuality.HIGH,
                sampleRate: 16000,
                numberOfChannels: 1,
                bitRate: 256000,
                linearPCMBitDepth: 16,
                linearPCMIsBigEndian: false,
                linearPCMIsFloat: false,
              },
              web: {
                mimeType: 'audio/wav',
                bitsPerSecond: 256000,
              },
            });
            await newRecording.startAsync();
            recordingRef.current = newRecording;
            
          } catch (streamError) {
            console.error('Error sending audio chunk:', streamError);
          }
        }
      }, 2000); // Stream audio every 2 seconds

      // Store the audio stream interval so we can clear it later
      (recordingRef.current as any).audioStreamInterval = audioStreamInterval;

    } catch (error) {
      console.error('Error starting audio recording:', error);
    }
  };

  const stopAudioRecording = async () => {
    // Stop audio streaming recording
    if (recordingRef.current) {
      try {
        // Clear the audio stream interval
        const audioStreamInterval = (recordingRef.current as any).audioStreamInterval;
        if (audioStreamInterval) {
          clearInterval(audioStreamInterval);
        }
        
        await recordingRef.current.stopAndUnloadAsync();
        recordingRef.current = null;
        console.log('Audio recording stopped');
      } catch (error) {
        console.error('Error stopping audio recording:', error);
      }
    }
    
    // Reset to base scale when stopping
    setCurrentScale(1.0);
  };

  React.useEffect(() => {
    const rotateAnimation = Animated.loop(
      Animated.timing(rotateValue, {
        toValue: 1,
        duration: 8000,
        easing: Easing.linear,
        useNativeDriver: true,
      })
    );

    rotateAnimation.start();

    return () => {
      rotateAnimation.stop();
    };
  }, []);

  // Pulsing animation is now handled in the volume monitoring loop

  const rotate = rotateValue.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  });

  const toggleActive = async () => {
    console.log('Toggling active state from', isActive, 'to', !isActive);
    const newActiveState = !isActive;
    setIsActive(newActiveState);
    
    if (newActiveState) {
      await startAudioRecording();
    } else {
      await stopAudioRecording();
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.centerContainer}>
        <Animated.View
          style={[
            styles.glowObject,
            {
              transform: [
                { rotate },
                { scale: currentScale },
              ],
            },
          ]}
        >
          <Animated.View style={[
            styles.wave1,
            isActive && styles.wave1Active,
            {
              transform: [
                { scale: rotateValue.interpolate({
                  inputRange: [0, 1],
                  outputRange: isActive ? [1, 1.8] : [1, 1.2]
                }) },
                { rotate: rotateValue.interpolate({
                  inputRange: [0, 1],
                  outputRange: ['0deg', '360deg']
                }) }
              ],
              opacity: isActive ? 0.6 : 0.1,
              shadowOpacity: isActive ? 0.8 : 0.1,
              shadowRadius: isActive ? 25 : 5,
            }
          ]} />
          <Animated.View style={[
            styles.wave2,
            isActive && styles.wave2Active,
            {
              transform: [
                { scale: rotateValue.interpolate({
                  inputRange: [0, 1],
                  outputRange: isActive ? [1.2, 2.2] : [1.2, 1.4]
                }) },
                { rotate: rotateValue.interpolate({
                  inputRange: [0, 1],
                  outputRange: ['360deg', '0deg']
                }) }
              ],
              opacity: isActive ? 0.5 : 0.05,
              shadowOpacity: isActive ? 0.7 : 0.05,
              shadowRadius: isActive ? 30 : 5,
            }
          ]} />
          <Animated.View style={[
            styles.wave3,
            isActive && styles.wave3Active,
            {
              transform: [
                { scale: rotateValue.interpolate({
                  inputRange: [0, 1],
                  outputRange: isActive ? [1.4, 2.6] : [1.4, 1.6]
                }) },
                { rotate: rotateValue.interpolate({
                  inputRange: [0, 1],
                  outputRange: ['0deg', '360deg']
                }) }
              ],
              opacity: isActive ? 0.4 : 0.03,
              shadowOpacity: isActive ? 0.6 : 0.03,
              shadowRadius: isActive ? 35 : 5,
            }
          ]} />
          
          {/* Additional waves when active - growing outwards */}
          {isActive && (
            <Animated.View style={[
              styles.wave4,
              {
                transform: [
                  { scale: rotateValue.interpolate({
                    inputRange: [0, 1],
                    outputRange: [1.8, 3.0]
                  }) },
                  { rotate: rotateValue.interpolate({
                    inputRange: [0, 1],
                    outputRange: ['180deg', '540deg']
                  }) }
                ],
                opacity: 0.3,
                shadowOpacity: 0.4,
                shadowRadius: 40,
              }
            ]} />
          )}
          
          {isActive && (
            <Animated.View style={[
              styles.wave5,
              {
                transform: [
                  { scale: rotateValue.interpolate({
                    inputRange: [0, 1],
                    outputRange: [2.0, 3.5]
                  }) },
                  { rotate: rotateValue.interpolate({
                    inputRange: [0, 1],
                    outputRange: ['90deg', '450deg']
                  }) }
                ],
                opacity: 0.2,
                shadowOpacity: 0.3,
                shadowRadius: 45,
              }
            ]} />
          )}
          
          {/* Extra expanding waves for more dramatic effect */}
          {isActive && (
            <Animated.View style={[
              styles.wave6,
              {
                transform: [
                  { scale: rotateValue.interpolate({
                    inputRange: [0, 1],
                    outputRange: [2.5, 4.0]
                  }) },
                  { rotate: rotateValue.interpolate({
                    inputRange: [0, 1],
                    outputRange: ['45deg', '405deg']
                  }) }
                ],
                opacity: 0.15,
                shadowOpacity: 0.2,
                shadowRadius: 50,
              }
            ]} />
          )}
          <TouchableOpacity
            style={styles.touchableCenter}
            onPress={toggleActive}
            activeOpacity={0.8}
          >
            {/* Glowing orb container */}
            <View style={styles.orbContainer}>
              {/* Main orb */}
              <View 
                style={[
                  styles.orb, 
                  { 
                    transform: [{ scale: currentScale }],
                    backgroundColor: '#892CDC',
                    shadowColor: '#892CDC',
                  }
                ]} 
              />
              {/* Glowing rings */}
              <View 
                style={[
                  styles.orbRing, 
                  { 
                    transform: [{ scale: currentScale * 1.3 }],
                    borderColor: '#892CDC',
                  }
                ]} 
              />
              <View 
                style={[
                  styles.orbRing, 
                  { 
                    transform: [{ scale: currentScale * 1.6 }],
                    borderColor: '#892CDC',
                    opacity: 0.6
                  }
                ]} 
              />
              <View 
                style={[
                  styles.orbRing, 
                  { 
                    transform: [{ scale: currentScale * 2.0 }],
                    borderColor: '#892CDC',
                    opacity: 0.3
                  }
                ]} 
              />
              {/* Floating particles */}
              <View 
                style={[
                  styles.particle, 
                  { 
                    transform: [
                      { translateX: Math.sin(animationTime * 0.003) * 30 },
                      { translateY: Math.cos(animationTime * 0.003) * 30 },
                      { scale: currentScale * 0.3 }
                    ],
                    backgroundColor: '#892CDC',
                  }
                ]} 
              />
              <View 
                style={[
                  styles.particle, 
                  { 
                    transform: [
                      { translateX: Math.sin(animationTime * 0.005 + Math.PI) * 40 },
                      { translateY: Math.cos(animationTime * 0.005 + Math.PI) * 40 },
                      { scale: currentScale * 0.2 }
                    ],
                    backgroundColor: '#892CDC',
                  }
                ]} 
              />
              <View 
                style={[
                  styles.particle, 
                  { 
                    transform: [
                      { translateX: Math.sin(animationTime * 0.004 + Math.PI/2) * 25 },
                      { translateY: Math.cos(animationTime * 0.004 + Math.PI/2) * 25 },
                      { scale: currentScale * 0.25 }
                    ],
                    backgroundColor: '#892CDC',
                  }
                ]} 
              />
            </View>
          </TouchableOpacity>
        </Animated.View>
        <Text style={styles.tapText}>
          {isActive ? 'tap to stop streaming' : 'tap to stream audio'}
        </Text>
        <View style={styles.statusContainer}>
          <Text style={[styles.statusText, { color: isConnected ? '#4CAF50' : '#F44336' }]}>
            {connectionStatus}
          </Text>
          {!isConnected && (
            <TouchableOpacity 
              style={styles.reconnectButton} 
              onPress={() => {
                disconnectWebSocket();
                console.log('Reconnecting...');
                initializeWebSocket();
              }}
            >
              <Text style={styles.reconnectText}>Reconnect</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#282828',
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  tapText: {
    color: '#888888',
    fontSize: 22,
    fontWeight: '300',
    marginTop: 65,
    letterSpacing: 1,
  },
  glowObject: {
    width: 200,
    height: 200,
    borderRadius: 100,
    position: 'relative',
    justifyContent: 'center',
    alignItems: 'center',
  },
  touchableCenter: {
    position: 'absolute',
    justifyContent: 'center',
    alignItems: 'center',
  },
  touchableCenterInner: {
    width: '100%',
    height: '100%',
    justifyContent: 'center',
    alignItems: 'center',
  },
  orbContainer: {
    width: 200,
    height: 200,
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
  },
  orb: {
    width: 80,
    height: 80,
    borderRadius: 40,
    position: 'absolute',
    shadowOffset: {
      width: 0,
      height: 0,
    },
    shadowOpacity: 0.8,
    shadowRadius: 20,
    elevation: 20,
  },
  orbRing: {
    width: 100,
    height: 100,
    borderRadius: 50,
    borderWidth: 2,
    position: 'absolute',
    shadowOffset: {
      width: 0,
      height: 0,
    },
    shadowOpacity: 0.6,
    shadowRadius: 15,
    elevation: 15,
  },
  particle: {
    width: 8,
    height: 8,
    borderRadius: 4,
    position: 'absolute',
    shadowOffset: {
      width: 0,
      height: 0,
    },
    shadowOpacity: 0.8,
    shadowRadius: 8,
    elevation: 8,
  },
  wave1: {
    width: 180,
    height: 180,
    borderRadius: 90,
    borderWidth: 2,
    borderColor: 'rgba(137, 44, 220, 0.3)',
    position: 'absolute',
    shadowColor: '#892CDC',
    shadowOffset: {
      width: 0,
      height: 0,
    },
    shadowOpacity: 0.6,
    shadowRadius: 15,
    elevation: 15,
  },
  wave1Active: {
    borderColor: 'rgba(137, 44, 220, 0.8)',
    shadowOpacity: 1.0,
    shadowRadius: 35,
    elevation: 35,
  },
  wave2: {
    width: 160,
    height: 160,
    borderRadius: 80,
    borderWidth: 1.5,
    borderColor: 'rgba(137, 44, 220, 0.2)',
    position: 'absolute',
    shadowColor: '#892CDC',
    shadowOffset: {
      width: 0,
      height: 0,
    },
    shadowOpacity: 0.4,
    shadowRadius: 10,
    elevation: 10,
  },
  wave2Active: {
    borderColor: 'rgba(137, 44, 220, 0.6)',
    shadowOpacity: 0.9,
    shadowRadius: 30,
    elevation: 30,
  },
  wave3: {
    width: 140,
    height: 140,
    borderRadius: 70,
    borderWidth: 1,
    borderColor: 'rgba(137, 44, 220, 0.1)',
    position: 'absolute',
    shadowColor: '#892CDC',
    shadowOffset: {
      width: 0,
      height: 0,
    },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 8,
  },
  wave3Active: {
    borderColor: 'rgba(137, 44, 220, 0.5)',
    shadowOpacity: 0.8,
    shadowRadius: 25,
    elevation: 25,
  },
  wave4: {
    width: 220,
    height: 220,
    borderRadius: 110,
    borderWidth: 1.5,
    borderColor: 'rgba(137, 44, 220, 0.2)',
    position: 'absolute',
    shadowColor: '#892CDC',
    shadowOffset: {
      width: 0,
      height: 0,
    },
    shadowOpacity: 0.3,
    shadowRadius: 20,
    elevation: 20,
  },
  wave5: {
    width: 260,
    height: 260,
    borderRadius: 130,
    borderWidth: 1,
    borderColor: 'rgba(137, 44, 220, 0.15)',
    position: 'absolute',
    shadowColor: '#892CDC',
    shadowOffset: {
      width: 0,
      height: 0,
    },
    shadowOpacity: 0.2,
    shadowRadius: 25,
    elevation: 25,
  },
  wave6: {
    width: 300,
    height: 300,
    borderRadius: 150,
    borderWidth: 0.8,
    borderColor: 'rgba(137, 44, 220, 0.1)',
    position: 'absolute',
    shadowColor: '#892CDC',
    shadowOffset: {
      width: 0,
      height: 0,
    },
    shadowOpacity: 0.15,
    shadowRadius: 30,
    elevation: 30,
  },
  titleContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stepContainer: {
    gap: 8,
    marginBottom: 8,
  },
  reactLogo: {
    height: 178,
    width: 290,
    bottom: 0,
    left: 0,
    position: 'absolute',
  },
  statusContainer: {
    marginTop: 30,
    alignItems: 'center',
    gap: 10,
  },
  statusText: {
    fontSize: 16,
    fontWeight: '500',
    letterSpacing: 0.5,
  },
  reconnectButton: {
    backgroundColor: 'rgba(137, 44, 220, 0.2)',
    paddingHorizontal: 20,
    marginTop: 20,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(137, 44, 220, 0.4)',
  },
  reconnectText: {
    color: '#892CDC',
    fontSize: 14,
    fontWeight: '500',
  },
});
