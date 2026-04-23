import { useState } from 'react';
import './App.css';
import {
  deliverMessage,
  dropMessage,
  invokeAction,
  type Simulation,
} from './sim/engine';
import { createPingPongSim, type PingMsg } from './sim/PingPong';
import { Grid } from './ui/Grid';

function App() {
  const [sim, setSim] = useState<Simulation<PingMsg>>(createPingPongSim);

  return (
    <div className="app">
      <header className="app-header">
        <h1>Paxos playground</h1>
        <button onClick={() => setSim(createPingPongSim())}>reset</button>
      </header>
      <div className="grid-scroll">
        <Grid
          sim={sim}
          onAction={(addr, a) => setSim(invokeAction(sim, addr, a))}
          onDeliver={(id) => setSim(deliverMessage(sim, id))}
          onDrop={(id) => setSim(dropMessage(sim, id))}
        />
      </div>
    </div>
  );
}

export default App;
