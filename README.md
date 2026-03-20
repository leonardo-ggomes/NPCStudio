# NPCBrain Studio

Editor modular para treinamento de NPCs com rede neural. Carregue um `.glb`, grave amostras de movimento, treine e entre no **modo Live** para ver NPCs autônomos em ação.

---

## Estrutura

```
studio/
├── index.html                   ← Entry point (HTML puro, sem bundler)
├── styles/
│   └── studio.css               ← Design system completo
├── assets/
│   └── human_model.glb          ← Modelo padrão (opcional)
└── src/
    ├── StudioApp.js             ← Orquestrador principal
    ├── core/
    │   ├── Matrix.js            ← Álgebra matricial (Float64Array + Xavier init)
    │   ├── NeuralNetwork.js     ← Rede multicamada + backprop + momentum
    │   ├── NPCBrain.js          ← Controller sensor→estado + experience replay
    │   └── BrainHUD.js          ← Canvas 2D HUD animado
    ├── scene/
    │   ├── SceneManager.js      ← Three.js scene, renderer, luzes, chão
    │   ├── CharacterController.js ← GLB loader, mixer, movimento orbital
    │   └── NPCAgent.js          ← NPC autônomo para modo Live
    ├── ui/
    │   └── StudioUI.js          ← Toda interação DOM (zero lógica de jogo)
    └── utils/
        ├── InputManager.js      ← Teclado + mouse + touch
        └── TrainingSession.js   ← Dataset, gravação, treino async
```

---

## Rodar localmente

**Requer servidor HTTP** (ES modules não funcionam via `file://`):

```bash
# Node
npx serve .

# Python
python -m http.server 8080

# VSCode: Live Server extension → Open with Live Server
```

Acesse `http://localhost:8080`

---

## Workflow

### 1. Importar modelo
Arraste um `.glb`/`.gltf` para o viewport, ou clique na zona de import.  
Coloque `human_model.glb` em `assets/` para carregar automaticamente.

### 2. Mapear animações
Na seção **ANIM MAP** (painel esquerdo), associe cada estado a um clip de animação do modelo.  
O auto-detect tenta encontrar clips por nome (ex: clip "walk_anim" → estado `walk`).

### 3. Gravar dataset
- Clique **▶ START RECORDING**
- Clique em um botão de estado (ex: `WALK`)
- Mova o NPC com `WASD` — amostras são capturadas automaticamente
- Troque de estado e repita para cada comportamento
- **⏹ STOP RECORDING** ao terminar

**Atalhos durante gravação:**  
`1–8` → ativa o estado correspondente instantaneamente

### 4. Treinar
- Ajuste **EPOCHS** e **LR** no painel direito
- Clique **▶ TRAIN NEURAL NET**
- O log mostra a convergência do erro
- Quando terminar, o cérebro está ativo — mova o NPC e veja o HUD responder

### 5. Modo Live
- Clique **▶ LIVE** na topbar (ou botão no painel)
- O player é controlado normalmente com `WASD`
- Até 3 NPCs autônomos aparecem usando o cérebro treinado
- `ESC` ou **✕ EXIT LIVE** volta ao studio

---

## API de uso externo

```js
// Exportar cérebro treinado como JSON
const brainJSON = document.querySelector('button#btn-export-brain').click();

// Usar em seu jogo Three.js
import { NPCBrain } from './src/core/NPCBrain.js';

const brain = NPCBrain.load(brainJSON);
brain.onStateChange = (newState, old) => npcAnimator.crossfadeTo(newState);

// No loop:
brain.sense({ speed: 0.5, angular: 0, isMoving: 1, isRunning: 0, turning: 0, stopped: 0 });
brain.step(deltaMs);
// brain.currentState → 'walk'
```

---

## Dependências

Todas carregadas via CDN — nenhuma instalação necessária:
- [Three.js r128](https://threejs.org)
- [IBM Plex Mono](https://fonts.google.com/specimen/IBM+Plex+Mono)

---

## Notas de performance

- `Float64Array` por linha na Matrix — cache-friendly
- Sparsity shortcut no `Matrix.multiply` (skip zero elements)
- Treino assíncrono em slices de `rAF` — sem frame drops
- `ResizeObserver` para resize correto sem polling
- FPS calculado com `Float32Array(60)` ring buffer
