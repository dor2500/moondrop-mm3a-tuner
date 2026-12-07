/* Built-in preset library (applied as custom PEQ on top of the device). */
(function (global) {
  'use strict';
  const P = (frequency, gain, q = 1) => ({ enabled: true, type: 'PEAKING', frequency, gain, q });
  const LS = (frequency, gain, q = 0.7) => ({ enabled: true, type: 'LOW_SHELF', frequency, gain, q });
  const HS = (frequency, gain, q = 0.7) => ({ enabled: true, type: 'HIGH_SHELF', frequency, gain, q });
  const HP = (frequency, q = 0.707) => ({ enabled: true, type: 'HIGH_PASS', frequency, gain: 0, q });
  const LP = (frequency, q = 0.707) => ({ enabled: true, type: 'LOW_PASS', frequency, gain: 0, q });

  const LIBRARY = [
    { id: 'flat', icon: 'flat', bands: [] },
    { id: 'bass-boost', icon: 'bass', bands: [LS(105, 6, 0.7), P(45, 1.5, 1.2)] },
    { id: 'bass-light', icon: 'bass', bands: [LS(110, 3, 0.7)] },
    { id: 'vocal', icon: 'mic', bands: [P(250, -2, 1.0), P(2500, 3, 1.0), P(5000, 1, 2)] },
    { id: 'desk', icon: 'desk', bands: [P(180, -3, 1.4), P(320, -1.5, 1.6), P(2200, 1, 1.2)] },
    { id: 'wall', icon: 'wall', bands: [LS(140, -4, 0.7), P(70, -1.5, 1.5)] },
    { id: 'night', icon: 'night', bands: [HP(40), LS(90, 4, 0.7), HS(9000, 2.5, 0.7), P(3000, -1, 1)] },
    { id: 'loudness', icon: 'loud', bands: [LS(80, 5, 0.7), HS(11000, 3, 0.7)] },
    { id: 'treble-soft', icon: 'soft', bands: [HS(7500, -3, 0.7), P(5500, -1.5, 2.5)] },
    { id: 'airy', icon: 'air', bands: [HS(12000, 3.5, 0.7)] },
    { id: 'speech', icon: 'speech', bands: [HP(90), P(250, -2.5, 1), P(3000, 3, 1.1), LP(14000)] },
    { id: 'footsteps', icon: 'game', bands: [LS(120, -2, 0.7), P(2000, 3, 1.2), P(4200, 2, 2)] },
    { id: 'classical', icon: 'music', bands: [LS(90, 1.5, 0.7), P(500, -0.5, 1), HS(10000, 1.5, 0.7)] },
    { id: 'edm', icon: 'bass', bands: [LS(70, 5, 0.8), P(400, -1.5, 1), HS(9000, 2.5, 0.7)] },
    { id: 'rock', icon: 'music', bands: [LS(100, 3, 0.7), P(800, -1.5, 1), P(3500, 2, 1.2), HS(10000, 2, 0.7)] },
    { id: 'jazz', icon: 'music', bands: [LS(120, 2, 0.7), P(1000, 1, 0.8), HS(8000, 1, 0.7)] },
  ];

  global.EQPresets = { LIBRARY };
})(window);
