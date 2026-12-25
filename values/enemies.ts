// Enemy spawning, despawning, health bar styling, reusable enemy designs, and enemy definitions.

import type { EditableEnemyDesign } from '../src/data/enemyDesign';
import type { EditableEnemyConfig } from '../src/data/enemies';

/** Seconds between each spawn attempt. */
export const ENEMY_SPAWN_ATTEMPT_INTERVAL = 0.25;

/** Probability (0 to 1) of spawning an enemy on each attempt. */
export const ENEMY_SPAWN_CHANCE = 0.05;

/** Min/max distance (world units) outside the visible screen edge for spawns. */
export const ENEMY_SPAWN_MARGIN_MIN = 1.8;
export const ENEMY_SPAWN_MARGIN_MAX = 4.5;

/** Extra distance (world units) beyond the visible screen radius before despawning. */
export const ENEMY_DESPAWN_BUFFER_BEYOND_SCREEN = 18;

/** Hit flash duration in seconds when an enemy takes damage. */
export const ENEMY_HIT_FLASH_DURATION = 0.1;

/** Turn smoothing factor when wandering toward a new heading. */
export const ENEMY_TURN_SMOOTHING = 5;

/** Enemy health bar dimensions (world units) and colors. */
export const ENEMY_HP_BAR_WIDTH = 1.85;
export const ENEMY_HP_BAR_HEIGHT = 0.2;
export const ENEMY_HP_BAR_BORDER = 0.036;
export const ENEMY_HP_BAR_FILL_COLOR = '#8be04e';
export const ENEMY_HP_BAR_BG_COLOR = '#262626';

/** Reusable visual & kinematic enemy designs (sizes in world units). */
export const ENEMY_DESIGNS: Record<string, EditableEnemyDesign> = {
  "baby_ant_design_1": {
    "name": "Ant Dark",
    "headBallId": "ball_zmokhqqao",
    "elements": [
      {
        "id": "mandible_f1inj979s",
        "kind": "mandible",
        "name": "Mandibule 2",
        "x": 0.35,
        "y": 0.15,
        "length": 0.2,
        "thickness": 0.12,
        "angle": -5,
        "curve": 0.14,
        "color": "#242424",
        "attachBallId": "ball_zmokhqqao"
      },
      {
        "id": "mandible_rcjb5634n",
        "kind": "mandible",
        "name": "Mandibule 1",
        "x": 0.35,
        "y": -0.15,
        "length": 0.2,
        "thickness": 0.12,
        "angle": 5,
        "curve": -0.14,
        "color": "#242424",
        "attachBallId": "ball_zmokhqqao"
      },
      {
        "id": "ball_ygx2p849h",
        "kind": "ball",
        "name": "Boule 2",
        "x": -0.4,
        "y": 0,
        "diameter": 0.7,
        "fillColor": "#5a6672",
        "outlineColor": "#414952",
        "outlineWidth": 0.1
      },
      {
        "id": "ball_zmokhqqao",
        "kind": "ball",
        "name": "Tête",
        "x": 0,
        "y": 0,
        "diameter": 0.9,
        "fillColor": "#5a6672",
        "outlineColor": "#414952",
        "outlineWidth": 0.12
      }
    ],
    "links": []
  },
  "baby_ant_design_1_copie": {
    "name": "Baby Ant Light",
    "headBallId": "ball_htgrk3wwc",
    "elements": [
      {
        "id": "mandible_93kx0nwwc",
        "kind": "mandible",
        "name": "Mandibule 2",
        "x": 0.20000000000000004,
        "y": 0.1,
        "length": 0.2,
        "thickness": 0.12,
        "angle": -5,
        "curve": 0.14,
        "color": "#474747",
        "attachBallId": "ball_htgrk3wwc"
      },
      {
        "id": "mandible_wntc9rwwc",
        "kind": "mandible",
        "name": "Mandibule 1",
        "x": 0.20000000000000004,
        "y": -0.10000000000000003,
        "length": 0.2,
        "thickness": 0.12,
        "angle": 5,
        "curve": -0.14,
        "color": "#474747",
        "attachBallId": "ball_htgrk3wwc"
      },
      {
        "id": "ball_htgrk3wwc",
        "kind": "ball",
        "name": "Tête",
        "x": 0,
        "y": 0,
        "diameter": 0.7,
        "fillColor": "#778592",
        "outlineColor": "#566069",
        "outlineWidth": 0.12
      }
    ],
    "links": []
  },
  "ant_design_1": {
    "name": "Ant Design 1",
    "headBallId": "ball_efmqm0a55",
    "elements": [
      {
        "id": "ball_efmqm0a55",
        "kind": "ball",
        "name": "Tête",
        "x": 0,
        "y": 0,
        "diameter": 1,
        "fillColor": "#6f7d8c",
        "outlineColor": "#444e59",
        "outlineWidth": 0.1
      }
    ],
    "links": []
  },
  "ant_design_dark_copie": {
    "name": "Ant Design Dark (copie)",
    "headBallId": "ball_hvw51gpmj",
    "elements": [
      {
        "id": "mandible_is7fjvpmj",
        "kind": "mandible",
        "name": "Mandibule 2",
        "x": 0.35,
        "y": 0.15,
        "length": 0.2,
        "thickness": 0.12,
        "angle": -5,
        "curve": 0.14,
        "color": "#242424",
        "attachBallId": "ball_hvw51gpmj"
      },
      {
        "id": "mandible_4q0k1gpmj",
        "kind": "mandible",
        "name": "Mandibule 1",
        "x": 0.35,
        "y": -0.15,
        "length": 0.2,
        "thickness": 0.12,
        "angle": 5,
        "curve": -0.14,
        "color": "#242424",
        "attachBallId": "ball_hvw51gpmj"
      },
      {
        "id": "ball_hvw51gpmj",
        "kind": "ball",
        "name": "Tête",
        "x": 0,
        "y": 0,
        "diameter": 0.9,
        "fillColor": "#5a6672",
        "outlineColor": "#394046",
        "outlineWidth": 0.12
      }
    ],
    "links": []
  },
  "baby_ant_design_1_copie_copie": {
    "name": "Baby Ant Dark",
    "headBallId": "ball_za9uc65a3",
    "elements": [
      {
        "id": "mandible_c56bfe5a3",
        "kind": "mandible",
        "name": "Mandibule 2",
        "x": 0.20000000000000004,
        "y": 0.1,
        "length": 0.2,
        "thickness": 0.12,
        "angle": -5,
        "curve": 0.14,
        "color": "#242424",
        "attachBallId": "ball_za9uc65a3"
      },
      {
        "id": "mandible_c6afz75a3",
        "kind": "mandible",
        "name": "Mandibule 1",
        "x": 0.20000000000000004,
        "y": -0.10000000000000003,
        "length": 0.2,
        "thickness": 0.12,
        "angle": 5,
        "curve": -0.14,
        "color": "#242424",
        "attachBallId": "ball_za9uc65a3"
      },
      {
        "id": "ball_za9uc65a3",
        "kind": "ball",
        "name": "Tête",
        "x": 0,
        "y": 0,
        "diameter": 0.7,
        "fillColor": "#5a6672",
        "outlineColor": "#414952",
        "outlineWidth": 0.12
      }
    ],
    "links": []
  },
  "ant_design_dark_copie_2": {
    "name": "Ant Light",
    "headBallId": "ball_0vbmjmd3a",
    "elements": [
      {
        "id": "mandible_p3r7xwd3a",
        "kind": "mandible",
        "name": "Mandibule 2",
        "x": 0.35,
        "y": 0.15,
        "length": 0.2,
        "thickness": 0.12,
        "angle": -5,
        "curve": 0.14,
        "color": "#474747",
        "attachBallId": "ball_0vbmjmd3a"
      },
      {
        "id": "mandible_ifjpykd3a",
        "kind": "mandible",
        "name": "Mandibule 1",
        "x": 0.35,
        "y": -0.15,
        "length": 0.2,
        "thickness": 0.12,
        "angle": 5,
        "curve": -0.14,
        "color": "#474747",
        "attachBallId": "ball_0vbmjmd3a"
      },
      {
        "id": "ball_cxteq9d3a",
        "kind": "ball",
        "name": "Boule 2",
        "x": -0.4,
        "y": 0,
        "diameter": 0.7,
        "fillColor": "#778592",
        "outlineColor": "#566069",
        "outlineWidth": 0.1
      },
      {
        "id": "ball_0vbmjmd3a",
        "kind": "ball",
        "name": "Tête",
        "x": 0,
        "y": 0,
        "diameter": 0.9,
        "fillColor": "#778592",
        "outlineColor": "#566069",
        "outlineWidth": 0.12
      }
    ],
    "links": []
  },
  "mite_design_1": {
    "name": "Mite",
    "headBallId": "ball_5j55kunfm",
    "elements": [
      {
        "id": "mandible_k751kbrcm",
        "kind": "mandible",
        "name": "Mandibule 2",
        "x": 0,
        "y": -0.075,
        "length": 0.1,
        "thickness": 0.07,
        "angle": 14,
        "curve": -0.15,
        "color": "#7c4831",
        "attachBallId": "ball_kck8vkjq0"
      },
      {
        "id": "mandible_z6apndkwb",
        "kind": "mandible",
        "name": "Mandibule 1",
        "x": 0,
        "y": 0.075,
        "length": 0.1,
        "thickness": 0.07,
        "angle": -14,
        "curve": 0.15,
        "color": "#7c4831",
        "attachBallId": "ball_kck8vkjq0"
      },
      {
        "id": "ball_5j55kunfm",
        "kind": "ball",
        "name": "Corp",
        "x": -0.3,
        "y": 0,
        "diameter": 0.5,
        "fillColor": "#d97f59",
        "outlineColor": "#9c5b40",
        "outlineWidth": 0.07
      },
      {
        "id": "ball_kck8vkjq0",
        "kind": "ball",
        "name": "Tête",
        "x": -0.1,
        "y": 0,
        "diameter": 0.3,
        "fillColor": "#d97f59",
        "outlineColor": "#9c5b40",
        "outlineWidth": 0.07
      }
    ],
    "links": []
  },
  "caterpillar_design_1": {
    "name": "Caterpillar",
    "headBallId": "ball_ysuicny5r",
    "elements": [
      {
        "id": "leg_6g9oth1yd",
        "kind": "leg",
        "name": "Patte 10",
        "x": -1,
        "y": -0.4,
        "length": 0.4,
        "thickness": 0.09,
        "angle": -90,
        "bend": 0.34,
        "color": "#2a2a2a",
        "animateWalk": true,
        "attachBallId": "ball_pwnkq5m2k"
      },
      {
        "id": "leg_rfzd4u0fb",
        "kind": "leg",
        "name": "Patte 9",
        "x": -1.6,
        "y": -0.4,
        "length": 0.4,
        "thickness": 0.09,
        "angle": -90,
        "bend": 0.34,
        "color": "#2a2a2a",
        "animateWalk": true,
        "attachBallId": "ball_ktoaxyo9q"
      },
      {
        "id": "leg_gd691myxg",
        "kind": "leg",
        "name": "Patte 8",
        "x": -2.2,
        "y": -0.4,
        "length": 0.4,
        "thickness": 0.09,
        "angle": -90,
        "bend": 0.34,
        "color": "#2a2a2a",
        "animateWalk": true,
        "attachBallId": "ball_5vivxi6oe"
      },
      {
        "id": "leg_k27wz7xgy",
        "kind": "leg",
        "name": "Patte 7",
        "x": -3.4,
        "y": -0.4,
        "length": 0.4,
        "thickness": 0.09,
        "angle": -90,
        "bend": 0.34,
        "color": "#2a2a2a",
        "animateWalk": true,
        "attachBallId": "ball_5o13bn8pg"
      },
      {
        "id": "leg_tdkq8budr",
        "kind": "leg",
        "name": "Patte 6",
        "x": -2.8000000000000003,
        "y": -0.4,
        "length": 0.4,
        "thickness": 0.09,
        "angle": -90,
        "bend": 0.34,
        "color": "#2a2a2a",
        "animateWalk": true,
        "attachBallId": "ball_dk8fgraf5"
      },
      {
        "id": "leg_m52ivlso9",
        "kind": "leg",
        "name": "Patte 5",
        "x": -3.4000000000000004,
        "y": 0.4,
        "length": 0.4,
        "thickness": 0.09,
        "angle": 90,
        "bend": -0.34,
        "color": "#2a2a2a",
        "animateWalk": true,
        "attachBallId": "ball_dk8fgraf5"
      },
      {
        "id": "leg_34fm59ptm",
        "kind": "leg",
        "name": "Patte 4",
        "x": -2.8,
        "y": 0.4,
        "length": 0.4,
        "thickness": 0.09,
        "angle": 90,
        "bend": -0.34,
        "color": "#2a2a2a",
        "animateWalk": true,
        "attachBallId": "ball_5o13bn8pg"
      },
      {
        "id": "leg_5l78qrnl4",
        "kind": "leg",
        "name": "Patte 3",
        "x": -2.2,
        "y": 0.4,
        "length": 0.4,
        "thickness": 0.09,
        "angle": 90,
        "bend": -0.34,
        "color": "#2a2a2a",
        "animateWalk": true,
        "attachBallId": "ball_5vivxi6oe"
      },
      {
        "id": "leg_19x9osc0a",
        "kind": "leg",
        "name": "Patte 2",
        "x": -1.6,
        "y": 0.4,
        "length": 0.4,
        "thickness": 0.09,
        "angle": 90,
        "bend": -0.34,
        "color": "#2a2a2a",
        "animateWalk": true,
        "attachBallId": "ball_ktoaxyo9q"
      },
      {
        "id": "ball_dk8fgraf5",
        "kind": "ball",
        "name": "Boule 6",
        "x": -3.4000000000000004,
        "y": 0,
        "diameter": 0.8,
        "fillColor": "#5ec94d",
        "outlineColor": "#449137",
        "outlineWidth": 0.1
      },
      {
        "id": "ball_5o13bn8pg",
        "kind": "ball",
        "name": "Boule 5",
        "x": -2.8,
        "y": 0,
        "diameter": 0.8,
        "fillColor": "#50b13e",
        "outlineColor": "#3a7f2d",
        "outlineWidth": 0.1
      },
      {
        "id": "ball_5vivxi6oe",
        "kind": "ball",
        "name": "Boule 4",
        "x": -2.2,
        "y": 0,
        "diameter": 0.8,
        "fillColor": "#5ec94d",
        "outlineColor": "#449137",
        "outlineWidth": 0.1
      },
      {
        "id": "ball_ktoaxyo9q",
        "kind": "ball",
        "name": "Boule 3",
        "x": -1.6,
        "y": 0,
        "diameter": 0.8,
        "fillColor": "#50b13e",
        "outlineColor": "#3a7f2d",
        "outlineWidth": 0.1
      },
      {
        "id": "leg_wknby19kj",
        "kind": "leg",
        "name": "Patte 1",
        "x": -1,
        "y": 0.4,
        "length": 0.4,
        "thickness": 0.09,
        "angle": 90,
        "bend": -0.34,
        "color": "#2a2a2a",
        "animateWalk": true,
        "attachBallId": "ball_pwnkq5m2k"
      },
      {
        "id": "ball_pwnkq5m2k",
        "kind": "ball",
        "name": "Boule 2",
        "x": -1,
        "y": 0,
        "diameter": 0.8,
        "fillColor": "#5ec94d",
        "outlineColor": "#449137",
        "outlineWidth": 0.1
      },
      {
        "id": "ball_ysuicny5r",
        "kind": "ball",
        "name": "Tête",
        "x": -0.6,
        "y": 0,
        "diameter": 0.6,
        "fillColor": "#50b13e",
        "outlineColor": "#3a7f2d",
        "outlineWidth": 0.1
      },
      {
        "id": "eye_06nkgz18y",
        "kind": "eye",
        "name": "Œil 1",
        "x": -0.6,
        "y": -0.1,
        "diameter": 0.1,
        "color": "#1e1e1e",
        "pupilColor": "#111111",
        "pupilRatio": 0,
        "hasHighlight": false,
        "attachBallId": "ball_ysuicny5r"
      },
      {
        "id": "eye_1ighjf2zc",
        "kind": "eye",
        "name": "Œil 2",
        "x": -0.6,
        "y": 0.1,
        "diameter": 0.1,
        "color": "#1e1e1e",
        "pupilColor": "#111111",
        "pupilRatio": 0,
        "hasHighlight": false,
        "attachBallId": "ball_ysuicny5r"
      }
    ],
    "links": [
      {
        "id": "link_0xrr8m1t4",
        "fromBallId": "ball_ktoaxyo9q",
        "toBallId": "ball_pwnkq5m2k",
        "type": "flexible"
      },
      {
        "id": "link_o7ae4e2k0",
        "fromBallId": "ball_pwnkq5m2k",
        "toBallId": "ball_ysuicny5r",
        "type": "flexible"
      },
      {
        "id": "link_93dxlxcjf",
        "fromBallId": "ball_dk8fgraf5",
        "toBallId": "ball_5o13bn8pg",
        "type": "flexible"
      },
      {
        "id": "link_83lw1ed6b",
        "fromBallId": "ball_5o13bn8pg",
        "toBallId": "ball_5vivxi6oe",
        "type": "flexible"
      },
      {
        "id": "link_pj98yddrd",
        "fromBallId": "ball_5vivxi6oe",
        "toBallId": "ball_ktoaxyo9q",
        "type": "flexible"
      }
    ]
  },
  "worm_design_1": {
    "name": "Worm Design 1",
    "headBallId": "ball_k7kfsgogz",
    "elements": [
      {
        "id": "ball_k7kfsgogz",
        "kind": "ball",
        "name": "Tête",
        "x": 0,
        "y": 0,
        "diameter": 1,
        "fillColor": "#6f7d8c",
        "outlineColor": "#444e59",
        "outlineWidth": 0.1
      }
    ],
    "links": []
  },
  "caterpillar_copie": {
    "name": "Worm",
    "headBallId": "ball_vai5c1z3b",
    "elements": [
      {
        "id": "ball_pjs9vyz3b",
        "kind": "ball",
        "name": "Boule 6",
        "x": -3.0000000000000004,
        "y": 0,
        "diameter": 0.6,
        "fillColor": "#d98a7c",
        "outlineColor": "#9c6359",
        "outlineWidth": 0.1
      },
      {
        "id": "ball_d3ge14z3b",
        "kind": "ball",
        "name": "Boule 5",
        "x": -2.5,
        "y": 0,
        "diameter": 0.6,
        "fillColor": "#d98a7c",
        "outlineColor": "#9c6359",
        "outlineWidth": 0.1
      },
      {
        "id": "ball_p4nmv1z3b",
        "kind": "ball",
        "name": "Boule 4",
        "x": -2,
        "y": 0,
        "diameter": 0.6,
        "fillColor": "#d98a7c",
        "outlineColor": "#9c6359",
        "outlineWidth": 0.1
      },
      {
        "id": "ball_srkh8gz3b",
        "kind": "ball",
        "name": "Boule 3",
        "x": -1.5,
        "y": 0,
        "diameter": 0.6,
        "fillColor": "#d98a7c",
        "outlineColor": "#9c6359",
        "outlineWidth": 0.1
      },
      {
        "id": "ball_emhbvfz3b",
        "kind": "ball",
        "name": "Boule 2",
        "x": -1,
        "y": 0,
        "diameter": 0.6,
        "fillColor": "#bb7468",
        "outlineColor": "#87544b",
        "outlineWidth": 0.1
      },
      {
        "id": "ball_vai5c1z3b",
        "kind": "ball",
        "name": "Tête",
        "x": -0.49999999999999994,
        "y": 0,
        "diameter": 0.6,
        "fillColor": "#d98a7c",
        "outlineColor": "#9c6359",
        "outlineWidth": 0.1
      },
      {
        "id": "eye_yrx68az3b",
        "kind": "eye",
        "name": "Œil 1",
        "x": -0.5,
        "y": -0.1,
        "diameter": 0.1,
        "color": "#1e1e1e",
        "pupilColor": "#111111",
        "pupilRatio": 0,
        "hasHighlight": false,
        "attachBallId": "ball_vai5c1z3b"
      },
      {
        "id": "eye_kynoo8z3b",
        "kind": "eye",
        "name": "Œil 2",
        "x": -0.5,
        "y": 0.1,
        "diameter": 0.1,
        "color": "#1e1e1e",
        "pupilColor": "#111111",
        "pupilRatio": 0,
        "hasHighlight": false,
        "attachBallId": "ball_vai5c1z3b"
      }
    ],
    "links": [
      {
        "id": "link_wlx4oqz3b",
        "fromBallId": "ball_srkh8gz3b",
        "toBallId": "ball_emhbvfz3b",
        "type": "flexible"
      },
      {
        "id": "link_f3o4mjz3b",
        "fromBallId": "ball_emhbvfz3b",
        "toBallId": "ball_vai5c1z3b",
        "type": "flexible"
      },
      {
        "id": "link_vflpp9z3b",
        "fromBallId": "ball_pjs9vyz3b",
        "toBallId": "ball_d3ge14z3b",
        "type": "flexible"
      },
      {
        "id": "link_295k5qz3b",
        "fromBallId": "ball_d3ge14z3b",
        "toBallId": "ball_p4nmv1z3b",
        "type": "flexible"
      },
      {
        "id": "link_1chkhmz3b",
        "fromBallId": "ball_p4nmv1z3b",
        "toBallId": "ball_srkh8gz3b",
        "type": "flexible"
      }
    ]
  }
};

/** All enemy definitions (base stats at Basic rarity; actual rarity is rolled randomly on spawn). */
export const ENEMIES: Record<string, EditableEnemyConfig> = {
  ennemi_1: {
    name: 'Baby Ant',
    maxHp: 10,
    designIds: ['baby_ant_design_1_copie', 'baby_ant_design_1_copie_copie'],
    wanderSpeedMin: 0.5,
    wanderSpeedMax: 0.7,
    wanderDurationMin: 1.4,
    wanderDurationMax: 3,
    idleDurationMin: 0.9,
    idleDurationMax: 2.2,
    drops: [
      { petalId: 'sunflower', chance: 0.45, minRarity: 'basic' },
      { petalId: 'rose', chance: 0.37, minRarity: 'basic' },
    ],
  },
  ennemi_2: {
    name: 'Ant',
    maxHp: 25,
    designIds: ['baby_ant_design_1', 'ant_design_dark_copie_2'],
    wanderSpeedMin: 0.7,
    wanderSpeedMax: 1,
    wanderDurationMin: 1.4,
    wanderDurationMax: 3,
    idleDurationMin: 0.9,
    idleDurationMax: 2.2,
    drops: [
      { petalId: 'sunflower', chance: 0.55, minRarity: 'common' },
      { petalId: 'rose', chance: 0.35, minRarity: 'common' },
      { petalId: 'daisy', chance: 0.175, minRarity: 'basic' },
    ],
  },
  ennemi_3: {
    name: 'Mite',
    maxHp: 45,
    designIds: ['mite_design_1'],
    wanderSpeedMin: 0.2,
    wanderSpeedMax: 0.4,
    wanderDurationMin: 1.4,
    wanderDurationMax: 3,
    idleDurationMin: 0.9,
    idleDurationMax: 2.2,
    drops: [
      { petalId: 'sunflower', chance: 0.55, minRarity: 'basic' },
      { petalId: 'sunflower', chance: 0.35, minRarity: 'common' },
      { petalId: 'rose', chance: 0.35, minRarity: 'basic' },
      { petalId: 'rose', chance: 0.25, minRarity: 'common' },
      { petalId: 'daisy', chance: 0.3, minRarity: 'basic' },
      { petalId: 'daisy', chance: 0.25, minRarity: 'basic' },
    ],
  },
  ennemi_4: {
    name: 'Caterpillar',
    maxHp: 100,
    designIds: ['caterpillar_design_1'],
    wanderSpeedMin: 0.5,
    wanderSpeedMax: 1,
    wanderDurationMin: 1.4,
    wanderDurationMax: 3,
    idleDurationMin: 0.9,
    idleDurationMax: 2.2,
    drops: [
      { petalId: 'sunflower', chance: 0.32, minRarity: 'common' },
      { petalId: 'rose', chance: 0.25, minRarity: 'common' },
      { petalId: 'daisy', chance: 0.2, minRarity: 'common' },
      { petalId: 'sunflower', chance: 0.1, minRarity: 'uncommon' },
    ],
  },
  ennemi_5: {
    name: 'Worm',
    maxHp: 25,
    designIds: ['caterpillar_copie'],
    wanderSpeedMin: 0.5,
    wanderSpeedMax: 1,
    wanderDurationMin: 1.4,
    wanderDurationMax: 3,
    idleDurationMin: 0.9,
    idleDurationMax: 2.2,
    drops: [
      { petalId: 'daisy', chance: 0.25, minRarity: 'basic' },
      { petalId: 'rose', chance: 0.25, minRarity: 'basic' },
      { petalId: 'sunflower', chance: 0.15, minRarity: 'common' },
    ],
  },
};
