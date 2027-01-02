(function () {
// Gray code with the data-valid bit (15) set, for the encoder tests
const g = (n) => 32768 | (n ^ (n >> 1));
// ASCII string to a 16-byte SINT buffer (zero padded), for the barcode tests
const bc = (s) => { const a = new Array(16).fill(0); for (let k = 0; k < s.length && k < 16; k++) a[k] = s.charCodeAt(k); return a; };
// n press strokes (one scan on, one scan off), for the die life tests
const strokes = (n) => [].concat(...Array.from({ length: n }, () => [[1, { Press_Cycle: true }], [1, { Press_Cycle: false }]]));
const NEW = [
// ---------------- 2026-11-26 ----------------
{
  id: 'pump-dry-run', title: 'Pump dry-run trip with reset hysteresis', diff: 'Medium', topics: ['Interlocks', 'Timers', 'Hysteresis'],
  desc: `<p>A transfer pump on a process skid must not run dry. While the pump is running, if suction pressure <code>Suction_PSI</code> stays <b>below 5.0 psi for 3 s</b>, latch <code>Dry_Run_Trip</code>, stop the pump and add 1 to <code>Trip_Count</code>. A dip that recovers before 3 s must not trip, and the next dip starts timing from zero.</p>
<ul>
<li><code>Pump_Run</code> = <code>Run_Cmd</code> AND NOT <code>Dry_Run_Trip</code>.</li>
<li>Only time low suction while the pump is actually running. A stopped pump with no pressure is normal.</li>
<li><code>Reset_PB</code> clears the trip only when suction has recovered to <b>8.0 psi or more</b>. A reset at 6 psi is refused. If <code>Run_Cmd</code> is still on, the pump restarts right away.</li>
<li>Each trip counts once in <code>Trip_Count</code>.</li>
</ul>
<p class="note">Scan time is 250 ms.</p>`,
  tags: [
    { name: 'Run_Cmd', type: 'BOOL', dir: 'in', d: 'From the sequence' },
    { name: 'Suction_PSI', type: 'REAL', dir: 'in', d: 'Suction pressure' },
    { name: 'Reset_PB', type: 'BOOL', dir: 'in', d: 'Operator reset' },
    { name: 'Pump_Run', type: 'BOOL', dir: 'out', d: 'Starter output' },
    { name: 'Dry_Run_Trip', type: 'BOOL', dir: 'out', d: 'Latched trip' },
    { name: 'Trip_Count', type: 'DINT', dir: 'out', d: 'Trips since power-up' },
    { name: 'Low_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, 3 s' }],
  starter: `Low_Tmr.PRE := 3000;\n\nPump_Run := Run_Cmd AND NOT Dry_Run_Trip;\n`,
  hints: ['Enable the TONR with Run_Cmd AND NOT Dry_Run_Trip AND Suction_PSI &lt; 5.0. A TONR resets the moment its enable drops, so a dip that recovers starts over.', 'The reset needs two conditions: Reset_PB AND Suction_PSI &gt;= 8.0. The gap between 5 and 8 psi is the hysteresis.'],
  solution: `IF Reset_PB AND Suction_PSI >= 8.0 THEN\n  Dry_Run_Trip := 0;\nEND_IF;\n\nLow_Tmr.PRE := 3000;\nLow_Tmr.TimerEnable := Run_Cmd AND NOT Dry_Run_Trip AND Suction_PSI < 5.0;\nTONR(Low_Tmr);\n\nIF Low_Tmr.DN THEN\n  Dry_Run_Trip := 1;\n  Trip_Count := Trip_Count + 1;\nEND_IF;\n\nPump_Run := Run_Cmd AND NOT Dry_Run_Trip;\n`,
  tests: [
    { name: 'Runs dry, reset refused, then reset', dt: 250, steps: [[4, { Run_Cmd: true, Suction_PSI: 20.0 }], [6, { Suction_PSI: 3.0 }], [10, {}], [4, { Reset_PB: true }], [4, { Reset_PB: false, Suction_PSI: 10.0 }], [4, { Reset_PB: true }], [4, { Reset_PB: false }]] },
    { name: 'Short dips, reset at 6 psi, stopped pump', hidden: true, dt: 250, steps: [[4, { Run_Cmd: true, Suction_PSI: 20.0 }], [8, { Suction_PSI: 4.0 }], [4, { Suction_PSI: 12.0 }], [8, { Suction_PSI: 4.0 }], [4, { Suction_PSI: 12.0 }], [16, { Suction_PSI: 2.0 }], [4, { Suction_PSI: 6.0, Reset_PB: true }], [4, { Reset_PB: false }], [4, { Suction_PSI: 9.0, Reset_PB: true }], [4, { Reset_PB: false, Run_Cmd: false, Suction_PSI: 0.0 }], [16, {}], [4, { Run_Cmd: true }], [16, {}]] }]
},
{
  id: 'modbus-crc16', title: 'Modbus RTU CRC-16', diff: 'Hard', topics: ['Bitwise', 'Serial comms', 'Nested loops'],
  desc: `<p>A VFD on a Modbus RTU serial link sends frames that end in a 16-bit CRC. Check it. The frame bytes are in <code>Msg[0..15]</code> (each 0–255), and <code>Msg_Len</code> says how many of them are real. Bytes past <code>Msg_Len</code> are left over from older frames, so ignore them.</p>
<p>The Modbus CRC-16 algorithm:</p>
<ol>
<li>Start with <code>CRC</code> = 16#FFFF.</li>
<li>For each byte: <code>CRC := CRC XOR byte</code>. Then repeat 8 times: if bit 0 of CRC is 1, shift CRC right one bit and XOR it with 16#A001; otherwise just shift it right one bit.</li>
</ol>
<p>Modbus sends the CRC <b>low byte first</b>. Set <code>CRC_Lo</code> = CRC AND 16#FF and <code>CRC_Hi</code> = the upper byte. <code>CRC_OK</code> is TRUE when they match the received <code>Rx_CRC_Lo</code> and <code>Rx_CRC_Hi</code>.</p>
<p>If <code>Msg_Len</code> is outside 1–16, set <code>Len_Fault</code> and leave <code>CRC</code>, <code>CRC_Lo</code> and <code>CRC_Hi</code> at 0, with <code>CRC_OK</code> FALSE.</p>
<p class="note">Logix ST has no shift operator. Shifting right by one bit is the same as dividing by 2 for these positive values. Example: the request 01 03 00 00 00 0A has CRC 16#CDC5, sent as C5 then CD.</p>`,
  tags: [
    { name: 'Msg', type: 'DINT', dim: 16, dir: 'in', d: 'ARRAY[0..15], bytes' },
    { name: 'Msg_Len', type: 'DINT', dir: 'in', d: 'Bytes in use, 1–16' },
    { name: 'Rx_CRC_Lo', type: 'DINT', dir: 'in', d: 'Received CRC, first byte' },
    { name: 'Rx_CRC_Hi', type: 'DINT', dir: 'in', d: 'Received CRC, second byte' },
    { name: 'CRC', type: 'DINT', dir: 'out', d: '0–65535' },
    { name: 'CRC_Lo', type: 'DINT', dir: 'out', d: '' },
    { name: 'CRC_Hi', type: 'DINT', dir: 'out', d: '' },
    { name: 'CRC_OK', type: 'BOOL', dir: 'out', d: '' },
    { name: 'Len_Fault', type: 'BOOL', dir: 'out', d: '' },
    { name: 'i', type: 'DINT', dir: 'int', d: 'Byte index' },
    { name: 'b', type: 'DINT', dir: 'int', d: 'Bit counter' }],
  starter: `Len_Fault := (Msg_Len < 1) OR (Msg_Len > 16);\nCRC := 0;\nCRC_Lo := 0;\nCRC_Hi := 0;\nCRC_OK := 0;\n`,
  hints: ['Two nested FOR loops: bytes 0 TO Msg_Len − 1 outside, 1 TO 8 bit shifts inside. Test bit 0 with <code>CRC.0</code> before you shift.', 'The low byte is CRC AND 16#FF and the high byte is CRC / 256. Compare Lo with Rx_CRC_Lo, because Modbus sends it first.'],
  solution: `Len_Fault := (Msg_Len < 1) OR (Msg_Len > 16);\nCRC := 0;\nCRC_Lo := 0;\nCRC_Hi := 0;\nCRC_OK := 0;\n\nIF NOT Len_Fault THEN\n  CRC := 16#FFFF;\n  FOR i := 0 TO Msg_Len - 1 DO\n    CRC := CRC XOR Msg[i];\n    FOR b := 1 TO 8 DO\n      IF CRC.0 THEN\n        CRC := ((CRC - 1) / 2) XOR 16#A001;\n      ELSE\n        CRC := CRC / 2;\n      END_IF;\n    END_FOR;\n  END_FOR;\n  CRC_Lo := CRC AND 16#FF;\n  CRC_Hi := CRC / 256;\n  CRC_OK := (CRC_Lo = Rx_CRC_Lo) AND (CRC_Hi = Rx_CRC_Hi);\nEND_IF;\n`,
  tests: [
    { name: 'Read-registers request', steps: [[1, { Msg: [1, 3, 0, 0, 0, 10, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], Msg_Len: 6, Rx_CRC_Lo: 197, Rx_CRC_Hi: 205 }], [1, { Rx_CRC_Lo: 205, Rx_CRC_Hi: 197 }]] },
    { name: 'Leftover bytes, full frame, bad length', hidden: true, steps: [[1, { Msg: [1, 3, 0, 0, 0, 1, 99, 99, 99, 99, 255, 255, 255, 255, 255, 255], Msg_Len: 6, Rx_CRC_Lo: 132, Rx_CRC_Hi: 10 }], [1, { Msg: [17, 16, 0, 1, 0, 2, 4, 0, 10, 1, 2, 255, 128, 127, 1, 254], Msg_Len: 16 }], [1, { Msg_Len: 0 }], [1, { Msg_Len: 17 }], [1, { Msg: [255, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], Msg_Len: 1 }]] }]
},
// ---------------- 2026-11-27 ----------------
{
  id: 'alarm-ack', title: 'Alarm acknowledge states (ISA-18.2)', diff: 'Medium', topics: ['Alarms', 'Edge detection', 'Timers'],
  desc: `<p>A high-level switch on a quench tank drives an alarm on the HMI. Build the alarm logic with proper acknowledge handling.</p>
<ul>
<li><code>Alarm_Active</code> turns on once <code>Alarm_Cond</code> has been TRUE for <b>2 s without a break</b>, and turns off as soon as <code>Alarm_Cond</code> goes FALSE. A blip shorter than 2 s never alarms, and the next one times from zero.</li>
<li>Each time <code>Alarm_Active</code> turns on, set <code>Unacked</code>.</li>
<li>A <b>press</b> of <code>Ack_PB</code> (its rising edge) clears <code>Unacked</code>. Holding the button in does not acknowledge an alarm that comes in later; the operator has to press it again.</li>
<li>If the alarm clears before anyone acknowledges it, <code>Unacked</code> stays on until it is acknowledged.</li>
<li><code>Horn</code> = <code>Alarm_Active</code> AND <code>Unacked</code>.</li>
<li><code>Alarm_State</code> for the HMI: 0 = normal, 1 = active and unacknowledged, 2 = active and acknowledged, 3 = cleared but still unacknowledged.</li>
</ul>
<p class="note">Scan time is 100 ms.</p>`,
  tags: [
    { name: 'Alarm_Cond', type: 'BOOL', dir: 'in', d: 'High-level switch' },
    { name: 'Ack_PB', type: 'BOOL', dir: 'in', d: 'Operator acknowledge' },
    { name: 'Alarm_Active', type: 'BOOL', dir: 'out', d: 'After the 2 s delay' },
    { name: 'Unacked', type: 'BOOL', dir: 'out', d: 'Waiting for acknowledge' },
    { name: 'Horn', type: 'BOOL', dir: 'out', d: '' },
    { name: 'Alarm_State', type: 'DINT', dir: 'out', d: '0 / 1 / 2 / 3' },
    { name: 'Delay_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, 2 s' },
    { name: 'Active_Prev', type: 'BOOL', dir: 'int', d: 'Edge memory' },
    { name: 'Ack_Prev', type: 'BOOL', dir: 'int', d: 'Edge memory' }],
  starter: `Delay_Tmr.PRE := 2000;\nDelay_Tmr.TimerEnable := Alarm_Cond;\nTONR(Delay_Tmr);\nAlarm_Active := Delay_Tmr.DN;\n`,
  hints: ['Unacked is a latch: set it on the rising edge of Alarm_Active, clear it on the rising edge of Ack_PB. Keep a _Prev bit for each edge.', 'Build Alarm_State last with IF / ELSIF from Alarm_Active and Unacked. Four combinations, four states.'],
  solution: `Delay_Tmr.PRE := 2000;\nDelay_Tmr.TimerEnable := Alarm_Cond;\nTONR(Delay_Tmr);\nAlarm_Active := Delay_Tmr.DN;\n\n// new alarm: needs acknowledging\nIF Alarm_Active AND NOT Active_Prev THEN\n  Unacked := 1;\nEND_IF;\nActive_Prev := Alarm_Active;\n\n// acknowledge on the press, not the hold\nIF Ack_PB AND NOT Ack_Prev THEN\n  Unacked := 0;\nEND_IF;\nAck_Prev := Ack_PB;\n\nHorn := Alarm_Active AND Unacked;\n\nIF Alarm_Active AND Unacked THEN\n  Alarm_State := 1;\nELSIF Alarm_Active THEN\n  Alarm_State := 2;\nELSIF Unacked THEN\n  Alarm_State := 3;\nELSE\n  Alarm_State := 0;\nEND_IF;\n`,
  tests: [
    { name: 'Alarm, acknowledge, clear', dt: 100, steps: [[3, {}], [10, { Alarm_Cond: true }], [15, {}], [1, { Ack_PB: true }], [5, { Ack_PB: false }], [5, { Alarm_Cond: false }]] },
    { name: 'Clears before acknowledge', dt: 100, steps: [[25, { Alarm_Cond: true }], [5, { Alarm_Cond: false }], [1, { Ack_PB: true }], [5, { Ack_PB: false }]] },
    { name: 'Blips, held ack, re-alarm', hidden: true, dt: 100, steps: [[10, { Alarm_Cond: true }], [4, { Alarm_Cond: false }], [15, { Alarm_Cond: true }], [5, { Alarm_Cond: false }], [1, { Ack_PB: true }], [25, { Alarm_Cond: true }], [5, {}], [1, { Ack_PB: false }], [1, { Ack_PB: true }], [5, { Ack_PB: false }], [5, { Alarm_Cond: false }], [25, { Alarm_Cond: true }], [5, { Alarm_Cond: false }], [5, {}]] }]
},
{
  id: 'burner-lightoff', title: 'Burner light-off sequence with lockout', diff: 'Hard', topics: ['CASE', 'Sequencing', 'Interlocks', 'Timers'],
  desc: `<p>A gas burner on a heat-treat furnace lights off in steps. Write the burner management sequence as a <code>CASE</code> on <code>Step</code>.</p>
<div class="scroll"><table class="tt"><tr><th>Step</th><th>Name</th><th>Outputs on</th><th>Leaves when</th></tr>
<tr><td>0</td><td>Idle</td><td>none</td><td>a <b>press</b> of <code>Start_PB</code> (rising edge) with no flame seen → 10. Holding Start in must not restart the burner.</td></tr>
<tr><td>10</td><td>Purge</td><td>Blower</td><td><code>Flame_Detected</code> (a flame before ignition is a fault) → 99. Otherwise after <b>5 s of purge with <code>Air_Flow_OK</code></b> → 20. If air flow drops, the purge starts again from zero.</td></tr>
<tr><td>20</td><td>Pilot trial</td><td>Blower, Igniter, Pilot</td><td>air flow lost → 99. After <b>3 s</b>: flame seen → 30, no flame → 99.</td></tr>
<tr><td>30</td><td>Run</td><td>Blower, Pilot, Main</td><td>flame lost or air flow lost → 99.</td></tr>
<tr><td>99</td><td>Lockout</td><td>Blower, <code>Lockout</code></td><td><code>Reset_PB</code> while <b>no flame is seen</b> → 0. A flame signal during reset means a stuck scanner, so the reset is refused.</td></tr></table></div>
<ul>
<li><code>Stop_PB</code> sends any step back to 0, <b>except lockout</b>. Only a reset clears a lockout.</li>
<li>Each step's timer starts from zero when the step is entered.</li>
<li>Outputs: <code>Blower_On</code>, <code>Igniter_On</code>, <code>Pilot_Valve</code>, <code>Main_Valve</code>, <code>Lockout</code>, driven from <code>Step</code> as in the table.</li>
</ul>
<p class="note">Scan time is 250 ms.</p>`,
  tags: [
    { name: 'Start_PB', type: 'BOOL', dir: 'in', d: '' },
    { name: 'Stop_PB', type: 'BOOL', dir: 'in', d: 'TRUE = stop' },
    { name: 'Air_Flow_OK', type: 'BOOL', dir: 'in', d: 'Combustion air switch' },
    { name: 'Flame_Detected', type: 'BOOL', dir: 'in', d: 'Flame scanner' },
    { name: 'Reset_PB', type: 'BOOL', dir: 'in', d: 'Lockout reset' },
    { name: 'Step', type: 'DINT', dir: 'out', d: '0 / 10 / 20 / 30 / 99' },
    { name: 'Blower_On', type: 'BOOL', dir: 'out', d: '' },
    { name: 'Igniter_On', type: 'BOOL', dir: 'out', d: '' },
    { name: 'Pilot_Valve', type: 'BOOL', dir: 'out', d: '' },
    { name: 'Main_Valve', type: 'BOOL', dir: 'out', d: '' },
    { name: 'Lockout', type: 'BOOL', dir: 'out', d: '' },
    { name: 'Step_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, step timer' },
    { name: 'Last_Step', type: 'DINT', dir: 'int', d: 'Step on the last scan' },
    { name: 'Start_Prev', type: 'BOOL', dir: 'int', d: 'Edge memory' },
    { name: 'Start_Edge', type: 'BOOL', dir: 'int', d: 'One-scan pulse' }],
  starter: `Start_Edge := Start_PB AND NOT Start_Prev;\nStart_Prev := Start_PB;\n\nCASE Step OF\n  0:\n    // idle\n  10:\n    // purge\nEND_CASE;\n`,
  hints: ['Run the step timer only when the step did not change since last scan (Step = Last_Step). That drops the enable for one scan on every change, which resets the TONR. In purge, also AND in Air_Flow_OK.', 'In step 20 the timer decides, and the flame picks where to go: IF Step_Tmr.DN THEN IF Flame_Detected THEN 30 ELSE 99. Put the Stop check after the CASE with Step &lt;&gt; 99.'],
  solution: `Start_Edge := Start_PB AND NOT Start_Prev;\nStart_Prev := Start_PB;\n\n// step timer: restarts on every step change\nIF Step = 10 THEN\n  Step_Tmr.PRE := 5000;\nELSE\n  Step_Tmr.PRE := 3000;\nEND_IF;\nStep_Tmr.TimerEnable := (Step = Last_Step) AND ((Step = 10 AND Air_Flow_OK) OR Step = 20);\nTONR(Step_Tmr);\nLast_Step := Step;\n\nCASE Step OF\n  0: // idle\n    IF Start_Edge AND NOT Flame_Detected THEN Step := 10; END_IF;\n  10: // purge\n    IF Flame_Detected THEN\n      Step := 99;\n    ELSIF Step_Tmr.DN THEN\n      Step := 20;\n    END_IF;\n  20: // pilot trial for ignition\n    IF NOT Air_Flow_OK THEN\n      Step := 99;\n    ELSIF Step_Tmr.DN THEN\n      IF Flame_Detected THEN Step := 30; ELSE Step := 99; END_IF;\n    END_IF;\n  30: // run\n    IF NOT Flame_Detected OR NOT Air_Flow_OK THEN Step := 99; END_IF;\n  99: // lockout\n    IF Reset_PB AND NOT Flame_Detected THEN Step := 0; END_IF;\nEND_CASE;\n\nIF Stop_PB AND Step <> 99 THEN\n  Step := 0;\nEND_IF;\n\nBlower_On   := Step = 10 OR Step = 20 OR Step = 30 OR Step = 99;\nIgniter_On  := Step = 20;\nPilot_Valve := Step = 20 OR Step = 30;\nMain_Valve  := Step = 30;\nLockout     := Step = 99;\n`,
  tests: [
    { name: 'Normal light-off and stop', dt: 250, steps: [[2, { Air_Flow_OK: true }], [1, { Start_PB: true }], [10, { Start_PB: false }], [16, {}], [1, { Flame_Detected: true }], [13, {}], [10, {}], [1, { Stop_PB: true }], [4, { Stop_PB: false, Flame_Detected: false }]] },
    { name: 'No flame on trial, then reset', dt: 250, steps: [[2, { Air_Flow_OK: true }], [1, { Start_PB: true }], [26, { Start_PB: false }], [20, {}], [4, { Reset_PB: true }], [4, { Reset_PB: false }]] },
    { name: 'Air loss in purge, flame failure, stuck scanner, held Start', hidden: true, dt: 250, steps: [[2, { Air_Flow_OK: true }], [1, { Start_PB: true }], [15, {}], [4, { Air_Flow_OK: false }], [14, { Air_Flow_OK: true }], [14, {}], [1, { Flame_Detected: true }], [20, {}], [5, { Flame_Detected: false }], [4, { Stop_PB: true }], [4, { Stop_PB: false, Flame_Detected: true, Reset_PB: true }], [4, { Flame_Detected: false }], [4, { Reset_PB: false }], [8, {}], [1, { Start_PB: false }], [1, { Start_PB: true }], [5, { Flame_Detected: true }], [4, { Start_PB: false }]] }]
},
// ---------------- 2026-11-28 ----------------
{
  id: 'vfd-control-word', title: 'VFD control word and status word', diff: 'Medium', topics: ['Comms data', 'Bit manipulation', 'Interlocks', 'Timers'],
  desc: `<p>A conveyor drive is controlled over EtherNet/IP. Each scan, build the <code>Control_Word</code> the PLC sends to the drive and decode the <code>Status_Word</code> the drive sends back.</p>
<div class="scroll"><table class="tt"><tr><th>Bit</th><th>Control_Word (PLC → drive)</th><th>Status_Word (drive → PLC)</th></tr>
<tr><td>0</td><td>Run</td><td>Ready</td></tr>
<tr><td>1</td><td>Reverse</td><td>Running</td></tr>
<tr><td>2</td><td>Fault reset</td><td>(not used)</td></tr>
<tr><td>3</td><td>(always 0)</td><td>Faulted</td></tr>
<tr><td>4</td><td>(always 0)</td><td>At speed</td></tr></table></div>
<ul>
<li>Build <code>Control_Word</code> from scratch every scan. Every bit not listed is 0.</li>
<li>Run (bit 0) = <code>Run_Cmd</code> AND drive Ready AND NOT drive Faulted AND NOT <code>Fail_To_Start</code>.</li>
<li>Reverse (bit 1) = <code>Reverse_Sel</code>.</li>
<li>Fault reset (bit 2) is on while <code>Fault_Reset_PB</code> is held, but <b>only when <code>Run_Cmd</code> is off</b>. A reset with the run command on would restart the conveyor by surprise.</li>
<li><code>Speed_Ref_Out</code> = <code>Speed_Ref</code> (0.01 Hz units) clamped to <b>0…6000</b>.</li>
<li><code>Drive_Running</code>, <code>Drive_Faulted</code> and <code>At_Speed</code> copy status bits 1, 3 and 4. The drive also sets other bits (warnings, internal flags) that you must ignore.</li>
<li><code>Fail_To_Start</code>: if the Run bit is on but the drive has not reported Running for <b>2 s without a break</b>, latch it. That drops the Run bit. The same reset condition as bit 2 clears it.</li>
</ul>
<p class="note">Scan time is 100 ms.</p>`,
  tags: [
    { name: 'Run_Cmd', type: 'BOOL', dir: 'in', d: 'From the sequence' },
    { name: 'Reverse_Sel', type: 'BOOL', dir: 'in', d: '' },
    { name: 'Fault_Reset_PB', type: 'BOOL', dir: 'in', d: '' },
    { name: 'Speed_Ref', type: 'DINT', dir: 'in', d: '0.01 Hz units' },
    { name: 'Status_Word', type: 'DINT', dir: 'in', d: 'From the drive' },
    { name: 'Control_Word', type: 'DINT', dir: 'out', d: 'To the drive' },
    { name: 'Speed_Ref_Out', type: 'DINT', dir: 'out', d: 'To the drive, 0…6000' },
    { name: 'Drive_Running', type: 'BOOL', dir: 'out', d: 'Status bit 1' },
    { name: 'Drive_Faulted', type: 'BOOL', dir: 'out', d: 'Status bit 3' },
    { name: 'At_Speed', type: 'BOOL', dir: 'out', d: 'Status bit 4' },
    { name: 'Fail_To_Start', type: 'BOOL', dir: 'out', d: 'Latched alarm' },
    { name: 'Reset_Req', type: 'BOOL', dir: 'int', d: 'Reset allowed and pressed' },
    { name: 'Fail_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, 2 s' }],
  starter: `Control_Word := 0;\nControl_Word.1 := Reverse_Sel;\n\nDrive_Running := Status_Word.1;\n`,
  hints: ['Test single bits with Status_Word.3, not Status_Word = 8. The drive sets other bits too, so a whole-word compare breaks as soon as a warning bit comes on.', 'Work out Reset_Req := Fault_Reset_PB AND NOT Run_Cmd first and use it for both bit 2 and clearing Fail_To_Start. Time the fail-to-start with a TONR enabled by Control_Word.0 AND NOT Status_Word.1.'],
  solution: `// reset only with the run command off\nReset_Req := Fault_Reset_PB AND NOT Run_Cmd;\nIF Reset_Req THEN\n  Fail_To_Start := 0;\nEND_IF;\n\n// build the control word fresh every scan\nControl_Word := 0;\nControl_Word.0 := Run_Cmd AND Status_Word.0 AND NOT Status_Word.3 AND NOT Fail_To_Start;\nControl_Word.1 := Reverse_Sel;\nControl_Word.2 := Reset_Req;\n\nIF Speed_Ref < 0 THEN\n  Speed_Ref_Out := 0;\nELSIF Speed_Ref > 6000 THEN\n  Speed_Ref_Out := 6000;\nELSE\n  Speed_Ref_Out := Speed_Ref;\nEND_IF;\n\n// decode single bits, ignore the rest\nDrive_Running := Status_Word.1;\nDrive_Faulted := Status_Word.3;\nAt_Speed      := Status_Word.4;\n\n// commanded to run but the drive never reports running\nFail_Tmr.PRE := 2000;\nFail_Tmr.TimerEnable := Control_Word.0 AND NOT Status_Word.1;\nTONR(Fail_Tmr);\nIF Fail_Tmr.DN THEN\n  Fail_To_Start := 1;\nEND_IF;\n`,
  tests: [
    { name: 'Start, reach speed, reverse, stop', dt: 100, steps: [[3, { Status_Word: 1, Speed_Ref: 3000 }], [5, { Run_Cmd: true }], [10, { Status_Word: 3 }], [10, { Status_Word: 19 }], [5, { Reverse_Sel: true }], [5, { Run_Cmd: false, Status_Word: 1 }]] },
    { name: 'Fail to start, refused reset, reset', dt: 100, steps: [[3, { Status_Word: 1 }], [30, { Run_Cmd: true }], [5, { Fault_Reset_PB: true }], [5, { Run_Cmd: false }], [5, { Fault_Reset_PB: false }]] },
    { name: 'Warning bits, clamps, drive fault, slow starts', hidden: true, dt: 100, steps: [[3, { Status_Word: 129, Speed_Ref: -50 }], [5, { Run_Cmd: true }], [10, { Status_Word: 131, Speed_Ref: 7500 }], [10, { Status_Word: 147 }], [5, { Status_Word: 139 }], [5, { Status_Word: 136 }], [5, { Fault_Reset_PB: true }], [5, { Run_Cmd: false }], [5, { Status_Word: 129, Fault_Reset_PB: false }], [15, { Run_Cmd: true }], [5, { Status_Word: 131 }], [15, { Status_Word: 129 }], [5, { Status_Word: 131 }], [5, { Run_Cmd: false, Status_Word: 129 }]] }]
},
{
  id: 'valve-characterization', title: 'Valve characterization lookup table', diff: 'Hard', topics: ['Arrays', 'Analog scaling', 'Loops', 'Data validation'],
  desc: `<p>The gas valve on a furnace burner has a non-linear flow curve: the first 30 % of travel passes much more gas than the last 30 %. To make the temperature loop behave the same at low and high fire, the PID output <code>Demand_Pct</code> goes through a characterization table before it drives the valve.</p>
<p>The table is <code>Num_Points</code> breakpoints in <code>X_Table</code> (demand %) and <code>Y_Table</code> (valve position %). Only the first <code>Num_Points</code> entries are used; the rest may hold anything.</p>
<ul>
<li><b>Check the table every scan.</b> It is bad if <code>Num_Points</code> is outside <b>2…10</b>, or if <code>X_Table</code> is not <b>strictly increasing</b> over the used entries (two equal X values would divide by zero). A bad table sets <code>Table_Fault</code>, <code>Valve_Pos</code> = 0.0, <code>Segment</code> = −1 and <code>Clamped</code> = 0.</li>
<li>Below the first breakpoint: <code>Valve_Pos</code> = first Y, <code>Segment</code> = 0, <code>Clamped</code> = 1. Above the last: last Y, <code>Segment</code> = <code>Num_Points</code> − 2, <code>Clamped</code> = 1. Exactly on an end breakpoint is not clamped.</li>
<li>Otherwise find the segment <code>i</code>: the <b>first</b> i where <code>Demand_Pct</code> ≤ <code>X_Table[i+1]</code>. Interpolate:<br><code>Valve_Pos = Y[i] + (Demand_Pct − X[i]) × (Y[i+1] − Y[i]) ÷ (X[i+1] − X[i])</code>, and set <code>Segment</code> = i.</li>
</ul>`,
  tags: [
    { name: 'Demand_Pct', type: 'REAL', dir: 'in', d: 'PID output' },
    { name: 'X_Table', type: 'REAL', dim: 10, dir: 'in', d: 'ARRAY[0..9] OF REAL, demand %' },
    { name: 'Y_Table', type: 'REAL', dim: 10, dir: 'in', d: 'ARRAY[0..9] OF REAL, valve %' },
    { name: 'Num_Points', type: 'DINT', dir: 'in', d: 'Breakpoints used' },
    { name: 'Valve_Pos', type: 'REAL', dir: 'out', d: 'To the valve' },
    { name: 'Segment', type: 'DINT', dir: 'out', d: 'Segment used, −1 on fault' },
    { name: 'Clamped', type: 'BOOL', dir: 'out', d: 'Demand outside the table' },
    { name: 'Table_Fault', type: 'BOOL', dir: 'out', d: 'Bad table' },
    { name: 'i', type: 'DINT', dir: 'int', d: 'Loop index' }],
  starter: `// 1. check the table\nTable_Fault := 0;\nIF Num_Points < 2 OR Num_Points > 10 THEN\n  Table_Fault := 1;\nEND_IF;\n\n// 2. clamp or find the segment, then interpolate\n`,
  hints: ['Check the length before you loop, and loop i from 0 TO Num_Points − 2 comparing X_Table[i+1] with X_Table[i]. Looping to 9 reads junk entries, and i+1 would run off the end of the array.', 'Handle below-first and above-last before searching. Then a WHILE Demand_Pct &gt; X_Table[i+1] loop starting at i = 0 always stops inside the table.'],
  solution: `// 1. check the table\nTable_Fault := 0;\nIF Num_Points < 2 OR Num_Points > 10 THEN\n  Table_Fault := 1;\nELSE\n  FOR i := 0 TO Num_Points - 2 DO\n    IF X_Table[i + 1] <= X_Table[i] THEN\n      Table_Fault := 1;\n    END_IF;\n  END_FOR;\nEND_IF;\n\n// 2. clamp or interpolate\nClamped := 0;\nIF Table_Fault THEN\n  Valve_Pos := 0.0;\n  Segment := -1;\nELSIF Demand_Pct < X_Table[0] THEN\n  Valve_Pos := Y_Table[0];\n  Segment := 0;\n  Clamped := 1;\nELSIF Demand_Pct > X_Table[Num_Points - 1] THEN\n  Valve_Pos := Y_Table[Num_Points - 1];\n  Segment := Num_Points - 2;\n  Clamped := 1;\nELSE\n  // first segment whose right end is at or above the demand\n  i := 0;\n  WHILE Demand_Pct > X_Table[i + 1] DO\n    i := i + 1;\n  END_WHILE;\n  Segment := i;\n  Valve_Pos := Y_Table[i] + (Demand_Pct - X_Table[i]) * (Y_Table[i + 1] - Y_Table[i]) / (X_Table[i + 1] - X_Table[i]);\nEND_IF;\n`,
  tests: (() => { const pad = a => a.concat(Array(10 - a.length).fill(0)); const T5 = { X_Table: pad([0, 25, 50, 75, 100]), Y_Table: pad([0, 10, 30, 60, 100]), Num_Points: 5 }; return [
    { name: '5-point table, inside', steps: [[1, { ...T5, Demand_Pct: 12.5 }], [1, { Demand_Pct: 50 }], [1, { Demand_Pct: 87.5 }], [1, { Demand_Pct: 100 }], [1, { Demand_Pct: 0 }], [1, { Demand_Pct: 62.5 }]] },
    { name: 'Outside the table', steps: [[1, { ...T5, Demand_Pct: -10 }], [1, { Demand_Pct: 120 }], [1, { Demand_Pct: 37.5 }]] },
    { name: 'Full 10-point table, last segment', hidden: true, steps: [[1, { X_Table: [0, 10, 20, 30, 40, 50, 60, 70, 80, 90], Y_Table: [0, 5, 15, 30, 50, 70, 85, 95, 99, 100], Num_Points: 10, Demand_Pct: 85 }], [1, { Demand_Pct: 90 }], [1, { Demand_Pct: 95 }], [1, { Demand_Pct: 15 }], [1, { Demand_Pct: 0 }]] },
    { name: 'Junk past Num_Points, bad tables', hidden: true, steps: [[1, { X_Table: pad([0, 50, 100, 5]), Y_Table: pad([0, 40, 100, 999]), Num_Points: 3, Demand_Pct: 75 }], [1, { Demand_Pct: 110 }], [1, { Num_Points: 4 }], [1, { Num_Points: 1 }], [1, { Num_Points: 11 }], [1, { Num_Points: 3, X_Table: pad([0, 50, 50, 5]) }], [1, { X_Table: pad([0, 50, 100, 5]), Demand_Pct: 25 }]] }]; })()
},
// ---------------- 2026-11-29 ----------------
{
  id: 'lag-filter', title: 'First-order lag filter for a noisy PV', diff: 'Medium', topics: ['Filtering', 'Analog', 'Clamping'],
  desc: `<p>The level transmitter on a quench tank is noisy, and the agitator makes it bounce. Smooth it with a first-order lag (exponential) filter before it goes to the HMI and the alarm logic.</p>
<ul>
<li><code>K_Used</code> is <code>Filter_K</code> clamped to <b>0.0–1.0</b>. Use <code>K_Used</code> in the filter, never the raw constant. K = 1 means no filtering, K = 0 freezes the output.</li>
<li>Each scan: <code>Filtered_PV := Filtered_PV + K_Used * (Raw_PV − Filtered_PV)</code>.</li>
<li>On the <b>first scan</b> (use the internal <code>Init_Done</code> bit) and on every scan that <code>Reset_Filter</code> is on, load <code>Filtered_PV</code> straight from <code>Raw_PV</code> instead of filtering, so the output doesn't crawl up from 0.</li>
<li>While <code>Input_Bad</code> is on (channel fault), hold <code>Filtered_PV</code> where it is. Don't filter, reset or initialize from a bad signal.</li>
</ul>
<p class="note">Example: with K = 0.5, starting at 0 with the raw value stepping to 16, the output goes 8, 12, 14, 15…</p>`,
  tags: [
    { name: 'Raw_PV', type: 'REAL', dir: 'in', d: 'Scaled level, %' },
    { name: 'Filter_K', type: 'REAL', dir: 'in', d: 'Filter constant from the HMI' },
    { name: 'Reset_Filter', type: 'BOOL', dir: 'in', d: 'Load output from raw' },
    { name: 'Input_Bad', type: 'BOOL', dir: 'in', d: 'Channel fault' },
    { name: 'Filtered_PV', type: 'REAL', dir: 'out', d: 'Smoothed level' },
    { name: 'K_Used', type: 'REAL', dir: 'out', d: 'Clamped constant' },
    { name: 'Init_Done', type: 'BOOL', dir: 'int', d: 'FALSE until the first good scan' }],
  starter: `K_Used := Filter_K;\n// clamp K_Used to 0.0 .. 1.0\n\n`,
  hints: ['Clamp with IF K_Used &lt; 0.0 THEN … ELSIF K_Used &gt; 1.0 THEN … END_IF. Logix ST has no LIMIT.', 'Wrap everything that changes Filtered_PV in IF NOT Input_Bad THEN. Inside it, IF Reset_Filter OR NOT Init_Done THEN load the raw value and set Init_Done, ELSE filter.'],
  solution: `K_Used := Filter_K;\nIF K_Used < 0.0 THEN\n  K_Used := 0.0;\nELSIF K_Used > 1.0 THEN\n  K_Used := 1.0;\nEND_IF;\n\nIF NOT Input_Bad THEN\n  IF Reset_Filter OR NOT Init_Done THEN\n    Filtered_PV := Raw_PV;\n    Init_Done := 1;\n  ELSE\n    Filtered_PV := Filtered_PV + K_Used * (Raw_PV - Filtered_PV);\n  END_IF;\nEND_IF;\n`,
  tests: [
    { name: 'Step response, bad input, reset', steps: [[1, { Raw_PV: 0.0, Filter_K: 0.5 }], [1, { Raw_PV: 16.0 }], [1, {}], [1, {}], [1, { Input_Bad: true, Raw_PV: 1000.0 }], [2, {}], [1, { Input_Bad: false, Raw_PV: 16.0 }], [1, { Reset_Filter: true, Raw_PV: 40.0 }], [1, { Reset_Filter: false }]] },
    { name: 'First scan, K out of range', hidden: true, steps: [[1, { Raw_PV: 64.0, Filter_K: 0.25 }], [1, { Raw_PV: 0.0 }], [1, {}], [1, { Filter_K: 2.0 }], [1, { Raw_PV: 20.0 }], [1, { Filter_K: -0.5, Raw_PV: 100.0 }], [3, {}], [1, { Filter_K: 0.5 }]] }]
},
{
  id: 'fault-event-log', title: 'Fault event log from a status word', diff: 'Hard', topics: ['Bit manipulation', 'Arrays', 'Alarms', 'Edge detection'],
  desc: `<p>A furnace's fault bits arrive packed in <code>Fault_Word</code>. Bits 0–15 are faults; bits 16–31 carry status information and must be ignored. Keep a log of the last 8 faults for the HMI.</p>
<ul>
<li><code>New_Faults</code> = the fault bits (0–15) that turned on <b>this scan</b>. A fault that stays on is logged once. A fault that clears and comes back is logged again.</li>
<li>For each new fault, record its fault code (bit number + 1, so bit 0 is code 1) at <code>Log[0]</code> and push the older entries down one place. The entry in <code>Log[7]</code> falls off. 0 means an empty slot.</li>
<li>If several faults come on in the same scan, log them from the lowest bit to the highest, so the highest bit ends up newest in <code>Log[0]</code>.</li>
<li><code>Event_Count</code> counts every logged fault, including ones that fell off the end.</li>
<li>While <code>Clear_Log</code> is on, set all 8 entries, <code>Event_Count</code> and <code>New_Faults</code> to 0 and log nothing. Keep tracking <code>Fault_Word</code> though: a fault that came on during the clear is <b>not</b> logged when the clear is released.</li>
</ul>
<p class="note">Bitwise <code>AND</code> and <code>NOT</code> work on DINTs. Indirect bit syntax: <code>New_Faults.[i]</code>.</p>`,
  tags: [
    { name: 'Fault_Word', type: 'DINT', dir: 'in', d: 'Bits 0–15 faults, 16–31 status' },
    { name: 'Clear_Log', type: 'BOOL', dir: 'in', d: 'HMI clear button' },
    { name: 'Log', type: 'DINT', dim: 8, dir: 'out', d: 'ARRAY[0..7], newest at [0]' },
    { name: 'Event_Count', type: 'DINT', dir: 'out', d: 'Faults logged since clear' },
    { name: 'New_Faults', type: 'DINT', dir: 'out', d: 'Fault bits that rose this scan' },
    { name: 'Prev_Word', type: 'DINT', dir: 'int', d: 'Last scan\'s Fault_Word' },
    { name: 'i', type: 'DINT', dir: 'int', d: 'Bit index' },
    { name: 'j', type: 'DINT', dir: 'int', d: 'Log index' }],
  starter: `New_Faults := Fault_Word AND NOT Prev_Word;\n\n// log each new fault here\n\nPrev_Word := Fault_Word;\n`,
  hints: ['Rising bits of a whole word in one line: Fault_Word AND NOT Prev_Word. Then AND with 16#FFFF to drop the status bits.', 'To push the log down, loop FOR j := 7 TO 1 BY -1 DO Log[j] := Log[j - 1]. Looping upward copies Log[0] into every slot.'],
  solution: `IF Clear_Log THEN\n  FOR j := 0 TO 7 DO\n    Log[j] := 0;\n  END_FOR;\n  Event_Count := 0;\n  New_Faults := 0;\nELSE\n  New_Faults := Fault_Word AND NOT Prev_Word AND 16#FFFF;\n  FOR i := 0 TO 15 DO\n    IF New_Faults.[i] THEN\n      FOR j := 7 TO 1 BY -1 DO\n        Log[j] := Log[j - 1];\n      END_FOR;\n      Log[0] := i + 1;\n      Event_Count := Event_Count + 1;\n    END_IF;\n  END_FOR;\nEND_IF;\n\nPrev_Word := Fault_Word;\n`,
  tests: [
    { name: 'Faults come, stay, clear and return', steps: [[1, { Fault_Word: 0 }], [1, { Fault_Word: 4 }], [3, {}], [1, { Fault_Word: 5 }], [1, { Fault_Word: 0 }], [1, { Fault_Word: 1 }]] },
    { name: 'Same-scan faults, status bits, overflow, clear', hidden: true, steps: [[1, { Fault_Word: 0 }], [1, { Fault_Word: 10 }], [1, { Fault_Word: 1048586 }], [1, { Fault_Word: 0 }], [1, { Fault_Word: 65535 }], [1, { Fault_Word: 0, Clear_Log: true }], [1, { Fault_Word: 32 }], [1, { Clear_Log: false }], [2, { Fault_Word: 160 }]] }]
},
// ---------------- 2026-11-30 ----------------
{
  id: 'shift-yield', title: 'Shift production counts and yield', diff: 'Easy', topics: ['Counters', 'Edge detection', 'REAL math'],
  desc: `<p>A packaging line has two photo-eyes after the checkweigher: <code>Good_Eye</code> pulses for every good pack and <code>Reject_Eye</code> for every reject. Track the shift's production for the HMI.</p>
<ul>
<li>Count one part per <b>pulse</b> (rising edge). A pack that sits in front of an eye for several scans counts once.</li>
<li><code>Total_Count</code> = <code>Good_Count</code> + <code>Reject_Count</code>.</li>
<li><code>Yield_Pct</code> = good ÷ total × 100 as a REAL, so 2 good out of 3 shows 66.667, not 66. When <code>Total_Count</code> is 0, <code>Yield_Pct</code> is 0.0 (never divide by zero).</li>
<li>On a <b>press</b> of <code>Shift_Change</code> (rising edge): copy <code>Good_Count</code> to <code>Last_Shift_Good</code> and <code>Yield_Pct</code> to <code>Last_Shift_Yield</code>, then zero both counts. Holding the button in must not keep zeroing: parts that pass while it is held count toward the new shift.</li>
<li>A part on the same scan as the shift change counts toward the new shift.</li>
</ul>`,
  tags: [
    { name: 'Good_Eye', type: 'BOOL', dir: 'in', d: 'Pulses per good pack' },
    { name: 'Reject_Eye', type: 'BOOL', dir: 'in', d: 'Pulses per reject' },
    { name: 'Shift_Change', type: 'BOOL', dir: 'in', d: 'HMI button' },
    { name: 'Good_Count', type: 'DINT', dir: 'out', d: 'This shift' },
    { name: 'Reject_Count', type: 'DINT', dir: 'out', d: 'This shift' },
    { name: 'Total_Count', type: 'DINT', dir: 'out', d: 'This shift' },
    { name: 'Yield_Pct', type: 'REAL', dir: 'out', d: 'Good ÷ total × 100' },
    { name: 'Last_Shift_Good', type: 'DINT', dir: 'out', d: 'Saved at shift change' },
    { name: 'Last_Shift_Yield', type: 'REAL', dir: 'out', d: 'Saved at shift change' },
    { name: 'Good_Prev', type: 'BOOL', dir: 'int', d: 'Edge memory' },
    { name: 'Rej_Prev', type: 'BOOL', dir: 'int', d: 'Edge memory' },
    { name: 'Shift_Prev', type: 'BOOL', dir: 'int', d: 'Edge memory' }],
  starter: `IF Good_Eye AND NOT Good_Prev THEN\n  Good_Count := Good_Count + 1;\nEND_IF;\nGood_Prev := Good_Eye;\n`,
  hints: ['Do the shift change first in the scan, then count. That way a part on the same scan lands in the new shift, and the saved yield is the one from the end of the old shift.', 'Good_Count * 100 / Total_Count is all DINT math and truncates. Put a REAL in the expression (100.0) so the division happens in REAL, and guard it with IF Total_Count &gt; 0.'],
  solution: `// shift change on the press, not the hold\nIF Shift_Change AND NOT Shift_Prev THEN\n  Last_Shift_Good := Good_Count;\n  Last_Shift_Yield := Yield_Pct;\n  Good_Count := 0;\n  Reject_Count := 0;\nEND_IF;\nShift_Prev := Shift_Change;\n\n// one count per pulse\nIF Good_Eye AND NOT Good_Prev THEN\n  Good_Count := Good_Count + 1;\nEND_IF;\nGood_Prev := Good_Eye;\n\nIF Reject_Eye AND NOT Rej_Prev THEN\n  Reject_Count := Reject_Count + 1;\nEND_IF;\nRej_Prev := Reject_Eye;\n\nTotal_Count := Good_Count + Reject_Count;\nIF Total_Count > 0 THEN\n  Yield_Pct := Good_Count * 100.0 / Total_Count;\nELSE\n  Yield_Pct := 0.0;\nEND_IF;\n`,
  tests: (() => { const G = [[1, { Good_Eye: true }], [1, { Good_Eye: false }]], R = [[1, { Reject_Eye: true }], [1, { Reject_Eye: false }]], S = [[1, { Shift_Change: true }], [1, { Shift_Change: false }]]; return [
    { name: 'Count a shift, change shift', steps: [[1, {}], ...G, ...G, ...G, ...R, ...S, ...G] },
    { name: 'Empty shift, long pulses, 2 of 3, held shift button', hidden: true, steps: [[1, {}], ...S, [4, { Good_Eye: true }], [1, { Good_Eye: false }], ...G, ...R, [3, { Shift_Change: true }], ...G, ...G, [3, {}], [1, { Shift_Change: false }], ...R, ...R, ...R, ...R, ...R, ...R, ...S] }]; })()
},
{
  id: 'rotary-indexer', title: 'Rotary index table, shortest path', diff: 'Hard', topics: ['Motion', 'Positioning', 'MOD', 'Edge detection', 'Timers'],
  desc: `<p>A rotary index table has 8 stations, numbered 0–7. The motor turns it clockwise (<code>Motor_CW</code>) or counter-clockwise (<code>Motor_CCW</code>). There is no encoder: <code>Index_Prox</code> is ON while the table sits at a station and turns OFF between stations. Track the position in <code>Table_Pos</code> (starts at 0) and move to the requested station the short way round.</p>
<ul>
<li>On a <b>press</b> of <code>Go_PB</code> (rising edge), when the table is not moving and not jammed:
  <ul><li>If <code>Target</code> is outside 0–7, set <code>Bad_Target</code> and don't move. A valid Go clears <code>Bad_Target</code>.</li>
  <li>Otherwise latch <code>Target</code> into <code>Dest</code>. Changing <code>Target</code> during a move has no effect.</li>
  <li>Clockwise distance = (Dest − Table_Pos + 8) MOD 8. If it is 0, don't move. If it is <b>4 or less</b>, go clockwise (a tie at 4 goes clockwise); otherwise go counter-clockwise.</li></ul></li>
<li>While moving, each <b>rising edge</b> of <code>Index_Prox</code> is one station: add 1 going clockwise, subtract 1 going counter-clockwise, wrapping 7 → 0 and 0 → 7. Stop as soon as <code>Table_Pos</code> = <code>Dest</code>. Ignore prox edges while stopped.</li>
<li><code>Steps_To_Go</code> = stations left in the current direction while moving, 0 when stopped.</li>
<li><b>Jam:</b> if the table is moving and <code>Index_Prox</code> stays OFF for <b>3 s</b>, latch <code>Jam</code> and stop. <code>Go_PB</code> is ignored while jammed. <code>Reset_PB</code> clears <code>Jam</code>; the table then waits for a new Go.</li>
<li><code>In_Position</code> = not moving AND not jammed AND <code>Table_Pos</code> = <code>Dest</code>.</li>
</ul>
<p class="note">Scan time is 100 ms. In Logix, MOD of a negative number is negative (−3 MOD 8 = −3), which is why the +8 is there.</p>`,
  tags: [
    { name: 'Go_PB', type: 'BOOL', dir: 'in', d: 'Start a move' },
    { name: 'Target', type: 'DINT', dir: 'in', d: 'Requested station 0–7' },
    { name: 'Index_Prox', type: 'BOOL', dir: 'in', d: 'ON at a station' },
    { name: 'Reset_PB', type: 'BOOL', dir: 'in', d: 'Jam reset' },
    { name: 'Motor_CW', type: 'BOOL', dir: 'out', d: '' },
    { name: 'Motor_CCW', type: 'BOOL', dir: 'out', d: '' },
    { name: 'Table_Pos', type: 'DINT', dir: 'out', d: 'Tracked station 0–7' },
    { name: 'Dest', type: 'DINT', dir: 'out', d: 'Latched target' },
    { name: 'Steps_To_Go', type: 'DINT', dir: 'out', d: 'Stations left' },
    { name: 'In_Position', type: 'BOOL', dir: 'out', d: '' },
    { name: 'Bad_Target', type: 'BOOL', dir: 'out', d: '' },
    { name: 'Jam', type: 'BOOL', dir: 'out', d: 'Latched' },
    { name: 'Moving', type: 'BOOL', dir: 'int', d: 'Move in progress' },
    { name: 'Dir_CW', type: 'BOOL', dir: 'int', d: 'TRUE = clockwise' },
    { name: 'Diff', type: 'DINT', dir: 'int', d: 'Clockwise distance' },
    { name: 'Go_Prev', type: 'BOOL', dir: 'int', d: 'Edge memory' },
    { name: 'Go_Edge', type: 'BOOL', dir: 'int', d: 'One-scan pulse' },
    { name: 'Index_Prev', type: 'BOOL', dir: 'int', d: 'Edge memory' },
    { name: 'Index_Edge', type: 'BOOL', dir: 'int', d: 'One-scan pulse' },
    { name: 'Jam_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, 3 s' }],
  starter: `Go_Edge := Go_PB AND NOT Go_Prev;\nGo_Prev := Go_PB;\nIndex_Edge := Index_Prox AND NOT Index_Prev;\nIndex_Prev := Index_Prox;\n\nIF Go_Edge AND NOT Moving AND NOT Jam THEN\n  // check Target, latch Dest, pick a direction\nEND_IF;\n`,
  hints: ['Pick the direction once, at the Go press, and keep it in Dir_CW. Diff := (Dest − Table_Pos + 8) MOD 8 is always 0–7, so Diff &lt;= 4 means clockwise is the short way. Without the +8, going from 6 to 3 gives −3 and sends the table the long way.', 'Wrap the position with MOD too: clockwise (Table_Pos + 1) MOD 8, counter-clockwise (Table_Pos + 7) MOD 8. For the jam, enable a TONR with Moving AND NOT Index_Prox; every station resets it.'],
  solution: `Go_Edge := Go_PB AND NOT Go_Prev;\nGo_Prev := Go_PB;\nIndex_Edge := Index_Prox AND NOT Index_Prev;\nIndex_Prev := Index_Prox;\n\nIF Reset_PB THEN\n  Jam := 0;\nEND_IF;\n\n// start a move\nIF Go_Edge AND NOT Moving AND NOT Jam THEN\n  IF Target < 0 OR Target > 7 THEN\n    Bad_Target := 1;\n  ELSE\n    Bad_Target := 0;\n    Dest := Target;\n    Diff := (Dest - Table_Pos + 8) MOD 8;\n    IF Diff <> 0 THEN\n      Dir_CW := Diff <= 4;\n      Moving := 1;\n    END_IF;\n  END_IF;\nEND_IF;\n\n// count stations\nIF Moving AND Index_Edge THEN\n  IF Dir_CW THEN\n    Table_Pos := (Table_Pos + 1) MOD 8;\n  ELSE\n    Table_Pos := (Table_Pos + 7) MOD 8;\n  END_IF;\n  IF Table_Pos = Dest THEN\n    Moving := 0;\n  END_IF;\nEND_IF;\n\n// jam watchdog\nJam_Tmr.PRE := 3000;\nJam_Tmr.TimerEnable := Moving AND NOT Index_Prox;\nTONR(Jam_Tmr);\nIF Jam_Tmr.DN THEN\n  Jam := 1;\n  Moving := 0;\nEND_IF;\n\nMotor_CW := Moving AND Dir_CW;\nMotor_CCW := Moving AND NOT Dir_CW;\nIF NOT Moving THEN\n  Steps_To_Go := 0;\nELSIF Dir_CW THEN\n  Steps_To_Go := (Dest - Table_Pos + 8) MOD 8;\nELSE\n  Steps_To_Go := (Table_Pos - Dest + 8) MOD 8;\nEND_IF;\nIn_Position := NOT Moving AND NOT Jam AND Table_Pos = Dest;\n`,
  tests: (() => { const St = [[5, { Index_Prox: false }], [4, { Index_Prox: true }]], Go = t => [[1, { Go_PB: true, Target: t }], [1, { Go_PB: false }]]; return [
    { name: 'Two stations CW, then 2 → 7 CCW', dt: 100, steps: [[3, { Index_Prox: true, Target: 0 }], ...Go(2), ...St, ...St, [3, {}], ...Go(7), ...St, ...St, ...St, [3, {}]] },
    { name: 'Tie, long pulse, target change, negative MOD', hidden: true, dt: 100, steps: [[3, { Index_Prox: true, Target: 0 }], ...Go(0), ...Go(4), ...St, [5, { Index_Prox: false, Target: 1 }], [8, { Index_Prox: true }], ...Go(1), ...St, ...St, [3, {}], ...Go(6), ...St, ...St, [3, {}], ...Go(3), ...St, ...St, ...St, [3, {}]] },
    { name: 'Jam, ignored Go, prox while stopped, bad target', hidden: true, dt: 100, steps: [[3, { Index_Prox: true, Target: 3 }], [1, { Go_PB: true }], [5, { Go_PB: false, Index_Prox: false }], [4, { Index_Prox: true }], [25, { Index_Prox: false }], [10, {}], [1, { Go_PB: true }], [3, { Go_PB: false }], [3, { Index_Prox: true, Reset_PB: true }], [3, { Reset_PB: false }], ...Go(9), [3, {}], ...Go(3), ...St, ...St, [3, {}]] }]; })()
},
// ---------------- 2026-12-01 ----------------
{
  id: 'two-hand-control', title: 'Two-hand press control (anti-tie-down)', diff: 'Medium', topics: ['Safety', 'Interlocks', 'Timers'],
  desc: `<p>A small hydraulic press is started with two palm buttons, <code>Left_PB</code> and <code>Right_PB</code>, so both of the operator's hands are clear of the die. Build the two-hand control logic.</p>
<ul>
<li><b>Concurrency:</b> <code>Press_Down</code> turns on only if both buttons are pressed within <b>0.5 s</b> of each other. Time the window from the moment the <b>first</b> button goes in. If the second button comes later than that, there is no stroke.</li>
<li><b>Hold to run:</b> <code>Press_Down</code> stays on only while both buttons are held. Releasing either one drops it straight away.</li>
<li><b>Anti-repeat:</b> after a stroke ends, or after a missed window, <b>both</b> buttons must be released before a new stroke is allowed. Letting go of one hand and pressing it again while the other is still held (a tied-down button) must not start a stroke.</li>
<li>Add 1 to <code>Cycle_Count</code> each time <code>Press_Down</code> turns on.</li>
</ul>
<p class="note">Scan time is 100 ms. Real two-hand control goes through a safety-rated relay or a GuardLogix controller. This is the standard logic it carries out.</p>`,
  tags: [
    { name: 'Left_PB', type: 'BOOL', dir: 'in', d: 'Palm button' },
    { name: 'Right_PB', type: 'BOOL', dir: 'in', d: 'Palm button' },
    { name: 'Press_Down', type: 'BOOL', dir: 'out', d: 'Press stroke valve' },
    { name: 'Cycle_Count', type: 'DINT', dir: 'out', d: 'Strokes since power-up' },
    { name: 'Armed', type: 'BOOL', dir: 'int', d: 'Both hands were off' },
    { name: 'Win_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, 0.5 s window' }],
  starter: `// arm only when both hands are off the buttons\nIF NOT Left_PB AND NOT Right_PB THEN\n  Armed := 1;\nEND_IF;\n\nWin_Tmr.PRE := 500;\n`,
  hints: ['Enable the window TONR with Left_PB OR Right_PB. It starts with the first button and only resets once both are released, so DN means "the window has passed".', 'Clear Armed when a stroke starts, and also when the window runs out without a stroke. Only "both released" sets it again.'],
  solution: `// arm only when both hands are off the buttons\nIF NOT Left_PB AND NOT Right_PB THEN\n  Armed := 1;\nEND_IF;\n\n// window starts with the first button\nWin_Tmr.PRE := 500;\nWin_Tmr.TimerEnable := Left_PB OR Right_PB;\nTONR(Win_Tmr);\n\nIF Armed AND Left_PB AND Right_PB AND NOT Win_Tmr.DN THEN\n  Press_Down := 1;\n  Armed := 0;\n  Cycle_Count := Cycle_Count + 1;\nEND_IF;\n\n// missed the window: wait for both hands off\nIF Armed AND Win_Tmr.DN THEN\n  Armed := 0;\nEND_IF;\n\nIF NOT (Left_PB AND Right_PB) THEN\n  Press_Down := 0;\nEND_IF;\n`,
  tests: [
    { name: 'Good stroke, tied-down retry, second stroke', dt: 100, steps: [[2, {}], [2, { Left_PB: true }], [4, { Right_PB: true }], [8, {}], [4, { Left_PB: false }], [4, { Left_PB: true }], [4, { Left_PB: false, Right_PB: false }], [4, { Left_PB: true, Right_PB: true }], [3, { Right_PB: false }]] },
    { name: 'Late second hand, re-press while held, right first', hidden: true, dt: 100, steps: [[2, {}], [12, { Left_PB: true }], [4, { Right_PB: true }], [4, { Left_PB: false }], [4, { Left_PB: true }], [4, { Left_PB: false }], [12, {}], [4, { Left_PB: true }], [4, { Left_PB: false, Right_PB: false }], [2, { Right_PB: true }], [4, { Left_PB: true }], [4, { Right_PB: false }], [4, { Left_PB: false }], [1, { Left_PB: true, Right_PB: true }], [1, { Left_PB: false }], [1, { Left_PB: true }], [3, {}], [4, { Left_PB: false, Right_PB: false }]] }]
},
{
  id: 'zpa-conveyor', title: 'Zero-pressure accumulation conveyor', diff: 'Hard', topics: ['Conveyors', 'Arrays', 'Bitwise', 'Edge detection'],
  desc: `<p>A roller conveyor is split into 8 zones that each have their own drive and photo-eye. Zone 0 is at the discharge end and zone 7 at the infeed, so product flows from zone 7 toward zone 0. Cartons must stop with gaps between them, never pushing on each other (zero-pressure accumulation).</p>
<ul>
<li>A zone runs when it is <b>empty</b> (its <code>Zone_Eye[i]</code> is off), <b>or</b> when the zone downstream of it is running this scan. So a blocked zone stops only when the zone in front of it has stopped.</li>
<li>What counts as "downstream running" for zone 0 is the release: a <b>press</b> of <code>Release_PB</code> (rising edge) while <code>Zone_Eye[0]</code> is blocked starts a release. The release ends when <code>Zone_Eye[0]</code> goes clear. Each press lets exactly one carton go: holding the button in must not release the next carton that arrives. A press while zone 0 is empty does nothing.</li>
<li>Starting is a cascade: when zone 0 starts, every blocked zone behind it that is waiting on it must start <b>on the same scan</b>, not one zone per scan.</li>
<li>A zone with <code>Zone_Fault[i]</code> on never runs, and zones behind it treat it as stopped.</li>
<li>When <code>Enable</code> is off, no zone runs and any release in progress is cancelled.</li>
<li><code>Run_Word</code>: bit <i>i</i> = <code>Zone_Run[i]</code>, every other bit 0 (sent to the HMI as one DINT).</li>
<li><code>Accum_Count</code> = number of zones that are blocked and not running. <code>Line_Full</code> is TRUE when all 8 are.</li>
</ul>`,
  tags: [
    { name: 'Enable', type: 'BOOL', dir: 'in', d: 'Line running' },
    { name: 'Zone_Eye', type: 'BOOL', dim: 8, dir: 'in', d: 'ARRAY[0..7], TRUE = blocked' },
    { name: 'Zone_Fault', type: 'BOOL', dim: 8, dir: 'in', d: 'ARRAY[0..7], drive faulted' },
    { name: 'Release_PB', type: 'BOOL', dir: 'in', d: 'Release one carton' },
    { name: 'Zone_Run', type: 'BOOL', dim: 8, dir: 'out', d: 'ARRAY[0..7], drive outputs' },
    { name: 'Run_Word', type: 'DINT', dir: 'out', d: 'Bit i = zone i running' },
    { name: 'Accum_Count', type: 'DINT', dir: 'out', d: 'Zones holding a carton' },
    { name: 'Line_Full', type: 'BOOL', dir: 'out', d: '' },
    { name: 'Releasing', type: 'BOOL', dir: 'int', d: 'Release in progress' },
    { name: 'Rel_Prev', type: 'BOOL', dir: 'int', d: 'Edge memory' },
    { name: 'Down_Run', type: 'BOOL', dir: 'int', d: 'Zone in front is running' },
    { name: 'i', type: 'DINT', dir: 'int', d: 'Zone index' }],
  starter: `Run_Word := 0;\nAccum_Count := 0;\nFOR i := 0 TO 7 DO\n  Zone_Run[i] := 0;\nEND_FOR;\n`,
  hints: ['Walk the zones from 0 up to 7, carrying "the zone in front is running" in a BOOL. Start it at Releasing for zone 0. Going the other way reads last scan\'s value for the zone in front, so the cascade takes 8 scans.', 'Set Releasing only on the rising edge of Release_PB with zone 0 blocked, and clear it whenever zone 0 is clear or Enable is off. Bits of Run_Word can be written with Run_Word.[i].'],
  solution: `// one carton per press of Release_PB\nIF Release_PB AND NOT Rel_Prev AND Zone_Eye[0] THEN\n  Releasing := 1;\nEND_IF;\nRel_Prev := Release_PB;\nIF NOT Zone_Eye[0] OR NOT Enable THEN\n  Releasing := 0;\nEND_IF;\n\n// discharge end first, so each zone sees this scan's result\nDown_Run := Releasing;\nRun_Word := 0;\nAccum_Count := 0;\nFOR i := 0 TO 7 DO\n  Zone_Run[i] := Enable AND NOT Zone_Fault[i] AND (NOT Zone_Eye[i] OR Down_Run);\n  Down_Run := Zone_Run[i];\n  Run_Word.[i] := Zone_Run[i];\n  IF Zone_Eye[i] AND NOT Zone_Run[i] THEN\n    Accum_Count := Accum_Count + 1;\n  END_IF;\nEND_FOR;\nLine_Full := (Accum_Count = 8);\n`,
  tests: (() => { const Z = s => s.split('').map(c => c === '1'), OK = Z('00000000'); return [
    { name: 'Accumulate, release one, fill up', steps: [[2, { Enable: true, Zone_Eye: Z('11100000'), Zone_Fault: OK }], [1, { Release_PB: true }], [2, { Release_PB: false }], [1, { Zone_Eye: Z('01100000') }], [2, { Zone_Eye: Z('11000000') }], [2, { Zone_Eye: Z('11111111') }]] },
    { name: 'Same-scan cascade, held release, empty-zone press', hidden: true, steps: [[2, { Enable: true, Zone_Eye: Z('11110000'), Zone_Fault: OK }], [1, { Release_PB: true }], [1, { Zone_Eye: Z('01110000') }], [1, { Zone_Eye: Z('11100000') }], [2, {}], [1, { Release_PB: false }], [1, { Zone_Eye: Z('01100000') }], [1, { Release_PB: true }], [2, { Zone_Eye: Z('11000000') }], [1, { Release_PB: false }]] },
    { name: 'Faulted zone, disable cancels release', hidden: true, steps: [[2, { Enable: true, Zone_Eye: Z('00001111'), Zone_Fault: Z('00010000') }], [2, { Zone_Fault: OK }], [2, { Zone_Eye: Z('10000000'), Zone_Fault: Z('00000100') }], [1, { Release_PB: true }], [1, { Release_PB: false }], [3, { Enable: false }], [3, { Enable: true }], [2, { Zone_Eye: Z('11111111'), Zone_Fault: OK }]] }]; })()
},
// ---------------- 2026-12-02 ----------------
{
  id: 'sump-pump-down', title: 'Sump pump-down with level hysteresis', diff: 'Easy', topics: ['Hysteresis', 'Interlocks', 'Edge detection'],
  desc: `<p>A sump under a furnace quench area collects cooling water. A level transmitter gives <code>Level_Pct</code> (0–100 %). Pump the sump down without short-cycling the motor.</p>
<ul>
<li><b>Start</b> pumping when the level reaches <b>70 % or more</b>. <b>Stop</b> when it falls to <b>30 % or less</b>. Anywhere in between, keep doing whatever the pump was doing. Keep this pump-down demand in the internal BOOL <code>Demand</code>.</li>
<li><code>Pump_Run</code> = <code>Demand</code> AND <code>Overload_OK</code>. If the overload trips, the pump stops. When it resets, the pump starts again if the sump still needs pumping down.</li>
<li>Add 1 to <code>Pump_Starts</code> each time <code>Pump_Run</code> turns on (once per start, not once per scan).</li>
<li><code>High_Alarm</code> turns on at <b>90 % or more</b> and stays on until the level drops <b>below 85 %</b>.</li>
</ul>`,
  tags: [
    { name: 'Level_Pct', type: 'REAL', dir: 'in', d: 'Sump level, 0–100 %' },
    { name: 'Overload_OK', type: 'BOOL', dir: 'in', d: 'Motor overload healthy' },
    { name: 'Pump_Run', type: 'BOOL', dir: 'out', d: 'Starter output' },
    { name: 'Pump_Starts', type: 'DINT', dir: 'out', d: 'Starts since power-up' },
    { name: 'High_Alarm', type: 'BOOL', dir: 'out', d: 'High level alarm' },
    { name: 'Demand', type: 'BOOL', dir: 'int', d: 'Pump-down demand' },
    { name: 'Run_Prev', type: 'BOOL', dir: 'int', d: 'Edge memory' }],
  starter: `IF Level_Pct >= 70.0 THEN\n  Demand := 1;\nEND_IF;\n`,
  hints: ['Use IF / ELSIF with no ELSE for Demand: set it at 70 % or more, clear it at 30 % or less, and leave it alone in between. That missing ELSE is the hysteresis.', 'Count on the rising edge: Pump_Run AND NOT Run_Prev, then copy Pump_Run into Run_Prev.'],
  solution: `// pump-down demand with a 30-70 % band\nIF Level_Pct >= 70.0 THEN\n  Demand := 1;\nELSIF Level_Pct <= 30.0 THEN\n  Demand := 0;\nEND_IF;\n\nPump_Run := Demand AND Overload_OK;\n\nIF Pump_Run AND NOT Run_Prev THEN\n  Pump_Starts := Pump_Starts + 1;\nEND_IF;\nRun_Prev := Pump_Run;\n\n// high alarm with a 5 % deadband\nIF Level_Pct >= 90.0 THEN\n  High_Alarm := 1;\nELSIF Level_Pct < 85.0 THEN\n  High_Alarm := 0;\nEND_IF;\n`,
  tests: [
    { name: 'Fill, pump down, high alarm', steps: [[2, { Overload_OK: true, Level_Pct: 50.0 }], [3, { Level_Pct: 75.0 }], [3, { Level_Pct: 50.0 }], [3, { Level_Pct: 25.0 }], [3, { Level_Pct: 80.0 }], [3, { Level_Pct: 95.0 }], [3, { Level_Pct: 87.0 }], [3, { Level_Pct: 80.0 }]] },
    { name: 'Overload trip, exact thresholds', hidden: true, steps: [[2, { Overload_OK: true, Level_Pct: 75.0 }], [3, { Overload_OK: false }], [3, { Overload_OK: true }], [3, { Level_Pct: 69.0 }], [3, { Level_Pct: 31.0 }], [3, { Level_Pct: 30.0 }], [3, { Level_Pct: 69.0 }], [3, { Level_Pct: 70.0 }], [3, { Level_Pct: 90.0 }], [3, { Level_Pct: 85.0 }], [3, { Level_Pct: 84.5 }], [3, { Overload_OK: false, Level_Pct: 20.0 }], [3, { Overload_OK: true }]] }]
},
{
  id: 'encoder-rollover', title: 'Encoder rollover position tracking', diff: 'Hard', topics: ['Motion', 'Integer math', 'Edge detection'],
  desc: `<p>A furnace car is driven along a rail and its position comes from an incremental encoder wired to a 16-bit high-speed counter. <code>Enc_Count</code> runs 0–65535 and wraps: moving forward, 65535 is followed by 0; moving back, 0 is followed by 65535. The car moves 40 counts per mm. Turn the raw count into a position that keeps counting past the wrap.</p>
<ul>
<li>Each scan, <code>Delta</code> = <code>Enc_Count</code> minus last scan's count, corrected for the wrap: if it is more than 32767, subtract 65536; if it is less than −32768, add 65536. Remember the count in <code>Last_Count</code> every scan.</li>
<li>On the very first scan there is no last count yet. Take <code>Enc_Count</code> as the reference and count no movement (use the internal BOOL <code>Init_Done</code>).</li>
<li>Add <code>Delta</code> to <code>Total_Counts</code>. <code>Position_mm</code> = <code>Total_Counts</code> / 40 as a REAL.</li>
<li>The car can never move more than 4000 counts in one scan. If <code>Delta</code> is above 4000 or below −4000, latch <code>Enc_Fault</code> and do not add that Delta. While <code>Enc_Fault</code> is on, <code>Total_Counts</code> holds (but <code>Last_Count</code> keeps updating).</li>
<li>A <b>press</b> of <code>Home_PB</code> (rising edge) sets <code>Total_Counts</code> to 0 and clears <code>Enc_Fault</code>. It acts after this scan's Delta is added, so <code>Position_mm</code> reads 0.0 on that scan. Holding the button does not keep zeroing the position.</li>
</ul>
<p class="note">Example: the count goes from 65500 to 30. The raw difference is −65470, which is below −32768, so Delta = −65470 + 65536 = +66 counts (forward 1.65 mm).</p>`,
  tags: [
    { name: 'Enc_Count', type: 'DINT', dir: 'in', d: 'Raw counter, 0–65535' },
    { name: 'Home_PB', type: 'BOOL', dir: 'in', d: 'Car is at the home mark' },
    { name: 'Delta', type: 'DINT', dir: 'out', d: 'Counts moved this scan' },
    { name: 'Total_Counts', type: 'DINT', dir: 'out', d: 'Counts from home' },
    { name: 'Position_mm', type: 'REAL', dir: 'out', d: 'Total_Counts / 40' },
    { name: 'Enc_Fault', type: 'BOOL', dir: 'out', d: 'Impossible jump seen' },
    { name: 'Last_Count', type: 'DINT', dir: 'int', d: 'Count from last scan' },
    { name: 'Init_Done', type: 'BOOL', dir: 'int', d: 'First scan done' },
    { name: 'Home_Prev', type: 'BOOL', dir: 'int', d: 'Edge memory' }],
  starter: `IF NOT Init_Done THEN\n  Last_Count := Enc_Count;\n  Init_Done := 1;\nEND_IF;\n\nDelta := Enc_Count - Last_Count;\n`,
  hints: ['After the raw subtraction, two IFs fix the wrap: a jump of more than half the counter range (32768) is really a short move the other way across 0.', 'Check the fault limit after the wrap correction, not before. A forward move across the wrap looks like −65470 before it is corrected. Divide by 40.0, not 40, so the position keeps its fraction.'],
  solution: `// first scan: take the current count as the reference\nIF NOT Init_Done THEN\n  Last_Count := Enc_Count;\n  Init_Done := 1;\nEND_IF;\n\n// change since last scan, corrected for the 16-bit wrap\nDelta := Enc_Count - Last_Count;\nIF Delta > 32767 THEN\n  Delta := Delta - 65536;\nELSIF Delta < -32768 THEN\n  Delta := Delta + 65536;\nEND_IF;\nLast_Count := Enc_Count;\n\n// a jump the car cannot make means a bad count\nIF Delta > 4000 OR Delta < -4000 THEN\n  Enc_Fault := 1;\nEND_IF;\nIF NOT Enc_Fault THEN\n  Total_Counts := Total_Counts + Delta;\nEND_IF;\n\n// home on the press, not while held\nIF Home_PB AND NOT Home_Prev THEN\n  Total_Counts := 0;\n  Enc_Fault := 0;\nEND_IF;\nHome_Prev := Home_PB;\n\nPosition_mm := Total_Counts / 40.0;\n`,
  tests: [
    { name: 'Forward across the wrap, then back', steps: [[1, { Enc_Count: 65000 }], [1, { Enc_Count: 65400 }], [1, { Enc_Count: 260 }], [1, { Enc_Count: 1060 }], [1, { Enc_Count: 60 }], [1, { Enc_Count: 65036 }], [1, { Home_PB: true }], [1, { Home_PB: false, Enc_Count: 65076 }]] },
    { name: 'First scan, held home, bad jump, re-home', hidden: true, steps: [[1, { Enc_Count: 30000 }], [1, { Enc_Count: 30400 }], [1, { Home_PB: true, Enc_Count: 30800 }], [2, { Enc_Count: 31000 }], [1, { Enc_Count: 31200 }], [1, { Home_PB: false, Enc_Count: 32000 }], [1, { Enc_Count: 40000 }], [1, { Enc_Count: 40100 }], [1, { Home_PB: true, Enc_Count: 40200 }], [1, { Home_PB: false, Enc_Count: 39190 }], [1, { Enc_Count: 1 }], [1, { Enc_Count: 65535 }], [1, { Enc_Count: 65000 }]] }]
},
// ---------------- 2026-12-03 ----------------
{
  id: 'belt-slip-watchdog', title: 'Belt slip detection (zero-speed switch)', diff: 'Medium', topics: ['Conveyors', 'Timers', 'Edge detection', 'Interlocks'],
  desc: `<p>A long incline conveyor has a proximity switch on its tail pulley. While the belt moves, a target on the pulley passes the switch, so <code>Speed_Prox</code> pulses on and off. If the drive runs but the belt slips or snaps, the pulses stop. Build the zero-speed trip.</p>
<ul>
<li><code>Motor_Out</code> = <code>Run_Cmd</code> AND NOT <code>Belt_Slip</code>.</li>
<li>Watch the pulses with the TONR <code>Pulse_Tmr</code> (1.0 s). It times while <code>Motor_Out</code> is on and restarts from zero on every <b>rising edge</b> of <code>Speed_Prox</code>. The pulley can stop with the target right in front of the switch, so a <code>Speed_Prox</code> that stays on is <b>not</b> movement.</li>
<li>Give the belt a <b>3.0 s</b> start-up grace with the TONR <code>Start_Tmr</code>, which times while <code>Motor_Out</code> is on. Once the grace is over, if <code>Pulse_Tmr</code> is done (no edge for 1.0 s), latch <code>Belt_Slip</code>. A belt that never moves at all trips when the grace runs out.</li>
<li><code>Belt_Slip</code> stops the motor on the same scan it latches. <code>Reset_PB</code> clears it, but <b>only while <code>Run_Cmd</code> is off</b>, so a reset can never restart the belt by itself.</li>
</ul>
<p class="note">Scan time is 100 ms.</p>`,
  tags: [
    { name: 'Run_Cmd', type: 'BOOL', dir: 'in', d: 'Run request from the sequence' },
    { name: 'Speed_Prox', type: 'BOOL', dir: 'in', d: 'Tail pulley prox, pulses while moving' },
    { name: 'Reset_PB', type: 'BOOL', dir: 'in', d: 'Fault reset' },
    { name: 'Motor_Out', type: 'BOOL', dir: 'out', d: 'Starter output' },
    { name: 'Belt_Slip', type: 'BOOL', dir: 'out', d: 'Latched slip trip' },
    { name: 'Start_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, 3.0 s start-up grace' },
    { name: 'Pulse_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, 1.0 s pulse watchdog' },
    { name: 'Pulse_Edge', type: 'BOOL', dir: 'int', d: 'One-scan pulse on each prox edge' },
    { name: 'Prox_Prev', type: 'BOOL', dir: 'int', d: 'Edge memory' }],
  starter: `Motor_Out := Run_Cmd AND NOT Belt_Slip;\n\nStart_Tmr.PRE := 3000;\nPulse_Tmr.PRE := 1000;\n`,
  hints: ['Make a one-scan Pulse_Edge from Speed_Prox AND NOT Prox_Prev. Enable Pulse_Tmr with Motor_Out AND NOT Pulse_Edge: dropping the enable for one scan resets a TONR.', 'Trip on Start_Tmr.DN AND Pulse_Tmr.DN, then work out Motor_Out again after the trip and reset logic so the motor stops on the trip scan.'],
  solution: `Motor_Out := Run_Cmd AND NOT Belt_Slip;\n\n// start-up grace\nStart_Tmr.PRE := 3000;\nStart_Tmr.TimerEnable := Motor_Out;\nTONR(Start_Tmr);\n\n// watchdog restarts on each rising edge of the prox\nPulse_Edge := Speed_Prox AND NOT Prox_Prev;\nProx_Prev := Speed_Prox;\nPulse_Tmr.PRE := 1000;\nPulse_Tmr.TimerEnable := Motor_Out AND NOT Pulse_Edge;\nTONR(Pulse_Tmr);\n\nIF Start_Tmr.DN AND Pulse_Tmr.DN THEN\n  Belt_Slip := 1;\nEND_IF;\n\n// reset only with the run request off\nIF Reset_PB AND NOT Run_Cmd THEN\n  Belt_Slip := 0;\nEND_IF;\n\nMotor_Out := Run_Cmd AND NOT Belt_Slip;\n`,
  tests: (() => { const P = n => { const s = []; for (let k = 0; k < n; k++) s.push([3, { Speed_Prox: true }], [3, { Speed_Prox: false }]); return s; }; return [
    { name: 'Run with pulses, belt stops, reset', dt: 100, steps: [[2, {}], [2, { Run_Cmd: true }], ...P(7), [10, {}], [4, { Reset_PB: true }], [4, { Run_Cmd: false }], [3, { Reset_PB: false }], [4, {}]] },
    { name: 'Never moves, prox stuck on, reset while running', hidden: true, dt: 100, steps: [[2, {}], [20, { Run_Cmd: true }], [20, {}], [4, { Reset_PB: true }], [4, { Run_Cmd: false }], [2, { Reset_PB: false }], [2, { Run_Cmd: true }], ...P(6), [5, { Speed_Prox: true }], [15, {}], [4, { Run_Cmd: false, Reset_PB: true }], [3, { Reset_PB: false, Speed_Prox: false }]] }]; })()
},
{
  id: 'vfd-bipolar-ramp', title: 'Bipolar VFD speed ramp (accel / decel)', diff: 'Hard', topics: ['Motion', 'Rate limiting', 'REAL math'],
  desc: `<p>A reversing transfer car runs on a VFD that takes a speed reference from −60 to +60 Hz (negative = reverse). Build the ramp that turns the operator's setpoint into a smooth <code>Speed_Ref</code>, so the car never jerks or slams into reverse.</p>
<ul>
<li><b>Target:</b> <code>Speed_SP</code>, clamped to −60.0 … +60.0. When <code>Run</code> is off, the target is 0.0 (the car ramps to a stop).</li>
<li>The routine runs in a <b>100 ms periodic task</b>, so each scan <code>Speed_Ref</code> may move toward the target by at most <code>rate / 10.0</code>. Never step past the target: land on it exactly.</li>
<li><b>Which rate:</b> use <code>Accel_Rate</code> (Hz/s) when the speed's size is growing, which means moving up while <code>Speed_Ref</code> ≥ 0, or moving down while <code>Speed_Ref</code> ≤ 0. Otherwise the car is slowing, so use <code>Decel_Rate</code>.</li>
<li><b>Through zero:</b> if a decel step would carry <code>Speed_Ref</code> across 0, stop it at exactly 0.0 for that scan. The next scan accelerates the other way.</li>
<li><b>Quick stop:</b> while <code>Quick_Stop</code> is on, <code>Speed_Ref</code> = 0.0 straight away (the drive's own fast stop takes over).</li>
<li><code>At_Speed</code> = <code>Run</code> AND NOT <code>Quick_Stop</code> AND <code>Speed_Ref</code> equals the target. <code>Zero_Speed</code> = <code>Speed_Ref</code> is 0.0.</li>
</ul>
<p class="note">Both rates are always positive. Example: Accel_Rate 10 and Decel_Rate 20 give steps of 1.0 Hz and 2.0 Hz per scan.</p>`,
  tags: [
    { name: 'Run', type: 'BOOL', dir: 'in', d: 'Run request' },
    { name: 'Quick_Stop', type: 'BOOL', dir: 'in', d: 'Fast stop' },
    { name: 'Speed_SP', type: 'REAL', dir: 'in', d: 'Operator setpoint, Hz' },
    { name: 'Accel_Rate', type: 'REAL', dir: 'in', d: 'Hz per second' },
    { name: 'Decel_Rate', type: 'REAL', dir: 'in', d: 'Hz per second' },
    { name: 'Speed_Ref', type: 'REAL', dir: 'out', d: 'Reference to the VFD, Hz' },
    { name: 'At_Speed', type: 'BOOL', dir: 'out', d: '' },
    { name: 'Zero_Speed', type: 'BOOL', dir: 'out', d: '' },
    { name: 'Target', type: 'REAL', dir: 'int', d: 'Clamped target' },
    { name: 'Step', type: 'REAL', dir: 'int', d: 'Largest change this scan' },
    { name: 'New_Ref', type: 'REAL', dir: 'int', d: 'Working value' }],
  starter: `// clamp the setpoint (no LIMIT in Logix ST)\nTarget := Speed_SP;\nIF Target > 60.0 THEN\n  Target := 60.0;\nEND_IF;\n`,
  hints: ['Handle "going up" and "going down" in separate branches. In the up branch, the rate is Accel_Rate if Speed_Ref >= 0.0, else Decel_Rate. The down branch is the mirror image.', 'Work in New_Ref and apply the limits in order: first the zero stop (Speed_Ref was negative and New_Ref went positive, or the reverse), then the target clamp. Only then copy New_Ref into Speed_Ref.'],
  solution: `// clamped target
Target := Speed_SP;
IF Target > 60.0 THEN
  Target := 60.0;
ELSIF Target < -60.0 THEN
  Target := -60.0;
END_IF;
IF NOT Run THEN
  Target := 0.0;
END_IF;

IF Quick_Stop THEN
  Speed_Ref := 0.0;
ELSIF Target > Speed_Ref THEN
  // moving up: speeding up forward, or slowing down in reverse
  IF Speed_Ref >= 0.0 THEN
    Step := Accel_Rate / 10.0;
  ELSE
    Step := Decel_Rate / 10.0;
  END_IF;
  New_Ref := Speed_Ref + Step;
  IF Speed_Ref < 0.0 AND New_Ref > 0.0 THEN
    New_Ref := 0.0;
  END_IF;
  IF New_Ref > Target THEN
    New_Ref := Target;
  END_IF;
  Speed_Ref := New_Ref;
ELSIF Target < Speed_Ref THEN
  // moving down: speeding up in reverse, or slowing down forward
  IF Speed_Ref <= 0.0 THEN
    Step := Accel_Rate / 10.0;
  ELSE
    Step := Decel_Rate / 10.0;
  END_IF;
  New_Ref := Speed_Ref - Step;
  IF Speed_Ref > 0.0 AND New_Ref < 0.0 THEN
    New_Ref := 0.0;
  END_IF;
  IF New_Ref < Target THEN
    New_Ref := Target;
  END_IF;
  Speed_Ref := New_Ref;
END_IF;

At_Speed := Run AND NOT Quick_Stop AND (Speed_Ref = Target);
Zero_Speed := (Speed_Ref = 0.0);
`,
  tests: [
    { name: 'Ramp up, step down, odd setpoint, stop', steps: [[2, { Accel_Rate: 10.0, Decel_Rate: 20.0, Speed_SP: 30.0 }], [10, { Run: true }], [25, {}], [3, { Speed_SP: 20.0 }], [10, {}], [3, { Speed_SP: 25.5 }], [5, {}], [5, { Run: false }], [10, {}]] },
    { name: 'Reverse through zero, clamp, quick stop', hidden: true, steps: [[2, { Accel_Rate: 10.0, Decel_Rate: 20.0, Speed_SP: 30.0, Run: true }], [30, {}], [5, { Speed_SP: -30.0 }], [12, {}], [10, {}], [20, {}], [3, { Speed_SP: -80.0 }], [30, {}], [1, { Quick_Stop: true }], [3, { Quick_Stop: false }], [10, { Run: false }], [20, {}]] },
    { name: 'Decel step that overshoots zero', hidden: true, steps: [[40, { Accel_Rate: 10.0, Decel_Rate: 25.0, Speed_SP: 31.0, Run: true }], [13, { Speed_SP: -10.0 }], [3, {}], [10, {}], [3, { Speed_SP: 10.0 }], [3, {}], [12, {}]] }]
},
{
  id: 'ai-wire-break', title: 'Analog input wire-break detection (NE43)', diff: 'Medium', topics: ['Analog scaling', 'Alarms', 'Timers'],
  desc: `<p>A furnace zone thermocouple transmitter sends 4–20 mA for 0–200 °C. If the loop wire breaks the signal drops toward 0 mA, and a failed transmitter drives it above 21 mA (NAMUR NE43). Scale the signal, and stop a broken loop from feeding garbage to the control logic.</p>
<ul>
<li><b>Signal bad</b>: <code>Raw_mA</code> &lt; 3.6 or <code>Raw_mA</code> &gt; 21.0. Anything from 3.6 to 21.0 is good.</li>
<li><b>While the signal is good</b>, <code>Temp_PV</code> = (<code>Raw_mA</code> − 4.0) × 12.5, clamped to 0.0 … 200.0. So 3.75 mA reads 0.0, not a negative temperature, and 20.5 mA reads 200.0.</li>
<li><b>While the signal is bad</b>, <code>Temp_PV</code> holds its last good value, starting on the very first bad scan.</li>
<li><code>Input_Fault</code> latches after the signal has been bad for <b>1.0 s</b> without a break (TONR <code>Bad_Tmr</code>), so a short glitch does not fault. It clears only after the signal has been good for <b>2.0 s</b> without a break (TONR <code>Good_Tmr</code>).</li>
<li><code>Fault_Count</code> adds 1 each time <code>Input_Fault</code> turns on.</li>
</ul>
<p class="note">Scan time is 100 ms. Logix ST has no LIMIT: clamp with IF / ELSIF.</p>`,
  tags: [
    { name: 'Raw_mA', type: 'REAL', dir: 'in', d: 'Loop current, mA' },
    { name: 'Temp_PV', type: 'REAL', dir: 'out', d: 'Scaled temperature, °C' },
    { name: 'Input_Fault', type: 'BOOL', dir: 'out', d: 'Latched loop fault' },
    { name: 'Fault_Count', type: 'DINT', dir: 'out', d: 'Number of faults' },
    { name: 'Sig_Bad', type: 'BOOL', dir: 'int', d: 'Signal out of the NE43 band' },
    { name: 'Scaled', type: 'REAL', dir: 'int', d: 'Working value' },
    { name: 'Bad_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, 1.0 s fault delay' },
    { name: 'Good_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, 2.0 s recovery delay' },
    { name: 'Fault_Prev', type: 'BOOL', dir: 'int', d: 'Edge memory' }],
  starter: `Sig_Bad := (Raw_mA < 3.6) OR (Raw_mA > 21.0);\n\nBad_Tmr.PRE := 1000;\nGood_Tmr.PRE := 2000;\n`,
  hints: ['Only write Temp_PV inside IF NOT Sig_Bad. Doing nothing on a bad scan is what holds the last good value.', 'Use two timers: Bad_Tmr enabled by Sig_Bad sets the fault, Good_Tmr enabled by NOT Sig_Bad clears it. Each resets the moment its condition breaks.'],
  solution: `Sig_Bad := (Raw_mA < 3.6) OR (Raw_mA > 21.0);

// scale and clamp, only from a good signal
IF NOT Sig_Bad THEN
  Scaled := (Raw_mA - 4.0) * 12.5;
  IF Scaled < 0.0 THEN
    Scaled := 0.0;
  ELSIF Scaled > 200.0 THEN
    Scaled := 200.0;
  END_IF;
  Temp_PV := Scaled;
END_IF;

// fault after 1 s bad, clear after 2 s good
Bad_Tmr.PRE := 1000;
Bad_Tmr.TimerEnable := Sig_Bad;
TONR(Bad_Tmr);
Good_Tmr.PRE := 2000;
Good_Tmr.TimerEnable := NOT Sig_Bad;
TONR(Good_Tmr);

IF Bad_Tmr.DN THEN
  Input_Fault := 1;
END_IF;
IF Good_Tmr.DN THEN
  Input_Fault := 0;
END_IF;

// count faults on the rising edge
IF Input_Fault AND NOT Fault_Prev THEN
  Fault_Count := Fault_Count + 1;
END_IF;
Fault_Prev := Input_Fault;
`,
  tests: [
    { name: 'Scale, short glitch, wire break, recovery', dt: 100, steps: [[3, { Raw_mA: 12.0 }], [5, { Raw_mA: 8.0 }], [4, { Raw_mA: 2.0 }], [5, { Raw_mA: 16.0 }], [20, { Raw_mA: 0.0 }], [8, { Raw_mA: 12.0 }], [20, {}]] },
    { name: 'Clamp band, over-range, bad blip during recovery', hidden: true, dt: 100, steps: [[3, { Raw_mA: 3.75 }], [3, { Raw_mA: 20.5 }], [15, { Raw_mA: 22.0 }], [6, { Raw_mA: 10.0 }], [6, { Raw_mA: 25.0 }], [16, { Raw_mA: 10.0 }], [10, {}], [15, { Raw_mA: 1.0 }], [5, {}]] }]
},
{
  id: 'tc-median-select', title: 'Zone temperature from the median of good thermocouples', diff: 'Hard', topics: ['Arrays', 'Sorting', 'Signal selection'],
  desc: `<p>A large heat-treat furnace zone has 5 thermocouples, <code>TC[0..4]</code> (°C). One reading can drift or fail, so the control temperature is the <b>median</b> of the good readings, which ignores a single bad value that an average would follow.</p>
<ul>
<li>A reading is <b>good</b> if 0.0 ≤ <code>TC[i]</code> ≤ 1300.0. An open thermocouple reads 9999 and a reversed one reads negative, so both are thrown out. <code>Good_Count</code> is the number of good readings.</li>
<li><b>2 or more good:</b> <code>Zone_Temp</code> = median of the good readings. With an odd count it is the middle value once sorted. With an even count it is the average of the two middle values. <code>Spread</code> = largest good reading − smallest good reading. <code>Zone_Fault</code> = FALSE.</li>
<li><b>Fewer than 2 good:</b> <code>Zone_Fault</code> = TRUE, <code>Zone_Temp</code> holds its last value, and <code>Spread</code> = 0.0.</li>
<li><code>Spread_Alarm</code> = <code>Spread</code> &gt; 25.0, so maintenance hears about a drifting thermocouple even though the median hides it.</li>
</ul>
<p class="note">Every scan starts fresh from the current <code>TC</code> values. Copy the good readings into <code>Work</code> and sort only the first <code>Good_Count</code> entries. Keep integer division exact: for an odd count the middle index is (N − 1) / 2, for an even count the two middle indexes are N / 2 − 1 and N / 2.</p>`,
  tags: [
    { name: 'TC', type: 'REAL', dim: 5, dir: 'in', d: 'ARRAY[0..4] OF REAL, °C' },
    { name: 'Zone_Temp', type: 'REAL', dir: 'out', d: 'Median of good readings' },
    { name: 'Good_Count', type: 'DINT', dir: 'out', d: 'Readings in range' },
    { name: 'Spread', type: 'REAL', dir: 'out', d: 'Max − min of good readings' },
    { name: 'Spread_Alarm', type: 'BOOL', dir: 'out', d: 'Spread over 25 °C' },
    { name: 'Zone_Fault', type: 'BOOL', dir: 'out', d: 'Fewer than 2 good readings' },
    { name: 'Work', type: 'REAL', dim: 5, dir: 'int', d: 'ARRAY[0..4] OF REAL, good readings' },
    { name: 'N', type: 'DINT', dir: 'int', d: 'Good reading count' },
    { name: 'i', type: 'DINT', dir: 'int', d: 'Loop index' },
    { name: 'j', type: 'DINT', dir: 'int', d: 'Loop index' },
    { name: 'Tmp', type: 'REAL', dir: 'int', d: 'Swap temp' }],
  starter: `// gather the good readings\nN := 0;\nFOR i := 0 TO 4 DO\n  \nEND_FOR;\n`,
  hints: ['Inside the gather loop, when TC[i] is good write it to Work[N] and then add 1 to N. That packs the good readings at the front of Work.', 'Bubble sort Work[0..N−1] with FOR i := 0 TO N − 2 and FOR j := 0 TO N − 2 − i. A FOR whose end is below its start runs zero times, so N of 0 or 1 is safe. Once sorted, Spread is Work[N − 1] − Work[0].'],
  solution: `// gather the good readings at the front of Work
N := 0;
FOR i := 0 TO 4 DO
  IF TC[i] >= 0.0 AND TC[i] <= 1300.0 THEN
    Work[N] := TC[i];
    N := N + 1;
  END_IF;
END_FOR;
Good_Count := N;

// bubble sort Work[0..N-1] ascending
FOR i := 0 TO N - 2 DO
  FOR j := 0 TO N - 2 - i DO
    IF Work[j] > Work[j + 1] THEN
      Tmp := Work[j];
      Work[j] := Work[j + 1];
      Work[j + 1] := Tmp;
    END_IF;
  END_FOR;
END_FOR;

IF N >= 2 THEN
  IF (N MOD 2) = 1 THEN
    Zone_Temp := Work[(N - 1) / 2];
  ELSE
    Zone_Temp := (Work[N / 2 - 1] + Work[N / 2]) / 2.0;
  END_IF;
  Spread := Work[N - 1] - Work[0];
  Zone_Fault := 0;
ELSE
  // not enough to trust: hold Zone_Temp
  Spread := 0.0;
  Zone_Fault := 1;
END_IF;

Spread_Alarm := Spread > 25.0;
`,
  tests: [
    { name: 'All good, one open TC, one drifting low', steps: [[1, { TC: [850, 852, 848, 855, 849] }], [1, { TC: [850, 852, 9999, 855, 849] }], [1, { TC: [850, 600, 851, 852, 849] }]] },
    { name: 'Reversed TC, even count, loss of TCs, range edges', hidden: true, steps: [[1, { TC: [-20, 900.5, 9999, 910, 905] }], [1, { TC: [-20, 900.5, 9999, 910, 9999] }], [1, { TC: [-20, 9999, 9999, 910, 9999] }], [2, { TC: [9999, 9999, 9999, 9999, 9999] }], [1, { TC: [1300, 0, 1300.5, 1290, 10] }], [1, { TC: [700, 1290, 690, 9999, 680] }]] }]
},
// ---------------- 2026-12-05 ----------------
{
  id: 'conveyor-prestart-horn', title: 'Conveyor pre-start warning horn', diff: 'Easy', topics: ['Timers', 'Interlocks', 'Edge detection'],
  desc: `<p>Before a long conveyor starts, anyone near it must be warned. Pressing start sounds a horn for <b>3 s</b>, and only then does the belt run.</p>
<ul>
<li>The line is <b>OK</b> when <code>EStop_OK</code> is TRUE and <code>Stop_PB</code> is not pressed.</li>
<li>On the <b>rising edge</b> of <code>Start_PB</code>, with the line OK and the belt not already running, enter the warning: <code>Warning</code> = TRUE.</li>
<li>While <code>Warning</code> is on, <code>Horn</code> is on. After 3 s of warning, turn <code>Warning</code> and the horn off and latch <code>Conveyor_Run</code> on.</li>
<li>Whenever the line is not OK, cancel everything at once: <code>Warning</code>, <code>Horn</code> and <code>Conveyor_Run</code> all go FALSE. A start press while the line is not OK is ignored.</li>
<li>Holding <code>Start_PB</code> down must never restart the belt by itself. Only a new press does.</li>
</ul>
<p class="note">Scan time is 100 ms. Time the warning with <code>Warn_Tmr</code> (TONR, preset 3000 ms).</p>`,
  tags: [
    { name: 'Start_PB', type: 'BOOL', dir: 'in', d: 'Start push button' },
    { name: 'Stop_PB', type: 'BOOL', dir: 'in', d: 'TRUE while pressed' },
    { name: 'EStop_OK', type: 'BOOL', dir: 'in', d: 'E-stop circuit healthy' },
    { name: 'Horn', type: 'BOOL', dir: 'out', d: 'Warning horn' },
    { name: 'Conveyor_Run', type: 'BOOL', dir: 'out', d: 'Belt starter' },
    { name: 'Warning', type: 'BOOL', dir: 'int', d: 'Pre-start warning active' },
    { name: 'Start_Edge', type: 'BOOL', dir: 'int', d: 'One-scan start pulse' },
    { name: 'Start_Prev', type: 'BOOL', dir: 'int', d: 'Edge memory' },
    { name: 'Warn_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, 3 s warning' }],
  starter: `Start_Edge := Start_PB AND NOT Start_Prev;\nStart_Prev := Start_PB;\n\nWarn_Tmr.PRE := 3000;\n`,
  hints: ['Check the line first: IF NOT (EStop_OK AND NOT Stop_PB) clear Warning and Conveyor_Run, ELSIF Start_Edge AND NOT Conveyor_Run set Warning.', 'Enable Warn_Tmr with Warning. When its DN bit comes on, clear Warning and set Conveyor_Run. Clearing Warning drops the timer enable, which resets the TONR for next time.'],
  solution: `// one-scan pulse on each new press
Start_Edge := Start_PB AND NOT Start_Prev;
Start_Prev := Start_PB;

// stop / e-stop cancel everything; a new press starts the warning
IF NOT EStop_OK OR Stop_PB THEN
  Warning := 0;
  Conveyor_Run := 0;
ELSIF Start_Edge AND NOT Conveyor_Run THEN
  Warning := 1;
END_IF;

// 3 s of horn, then run
Warn_Tmr.PRE := 3000;
Warn_Tmr.TimerEnable := Warning;
TONR(Warn_Tmr);
IF Warn_Tmr.DN THEN
  Warning := 0;
  Conveyor_Run := 1;
END_IF;

Horn := Warning;
`,
  tests: [
    { name: 'Press start, horn, belt runs, stop', dt: 100, steps: [[3, { EStop_OK: true }], [2, { Start_PB: true }], [10, { Start_PB: false }], [25, {}], [5, { Stop_PB: true }], [5, { Stop_PB: false }]] },
    { name: 'Held start button, e-stop during warning, start with stop held', hidden: true, dt: 100, steps: [[3, { EStop_OK: true }], [40, { Start_PB: true }], [5, { Stop_PB: true }], [10, { Stop_PB: false }], [3, { Start_PB: false }], [10, { Start_PB: true }], [5, { EStop_OK: false }], [5, { EStop_OK: true }], [3, { Start_PB: false, Stop_PB: true }], [5, { Start_PB: true }], [5, { Stop_PB: false }], [3, { Start_PB: false }], [20, { Start_PB: true }], [15, {}]] }]
},
{
  id: 'gray-encoder-decode', title: 'Absolute encoder Gray code decode', diff: 'Medium', topics: ['Bit manipulation', 'Motion', 'Loops'],
  desc: `<p>A furnace door rotary actuator has a 12-bit single-turn absolute encoder wired to a parallel input card. Absolute encoders send <b>Gray code</b>, where only one bit changes between neighbouring positions, so a reading taken mid-change is never wildly wrong. The PLC must turn it back into a binary position.</p>
<ul>
<li><code>Enc_Word</code> bits 0–11 are the Gray code. Bit 15 is the encoder's <b>data valid</b> bit. Bits 12–14 are other status bits and must be ignored.</li>
<li>Gray to binary: the top bit is the same, B11 = G11. Every lower bit is the binary bit above it XOR the Gray bit: B<sub>i</sub> = B<sub>i+1</sub> XOR G<sub>i</sub>, working down from bit 10 to bit 0.</li>
<li><code>Position</code> = the binary value (0–4095). <code>Angle_Deg</code> = <code>Position</code> × 360 / 4096, as a REAL (so position 1 is 0.087890625°).</li>
<li>When bit 15 is off: <code>Enc_Fault</code> = TRUE and <code>Position</code> and <code>Angle_Deg</code> hold their last good values. When it is on, <code>Enc_Fault</code> = FALSE.</li>
<li><code>In_Window</code> is TRUE when the data is valid and <code>Position</code> is inside <code>Win_Lo</code>..<code>Win_Hi</code> (both inclusive). If <code>Win_Lo</code> &gt; <code>Win_Hi</code> the window crosses zero, e.g. 4000..100 means 4000–4095 or 0–100.</li>
</ul>
<p class="note">Indirect bit syntax works for reading and writing: <code>Bin.[i]</code>. Bitwise <code>AND</code> works on DINTs, and <code>16#0FFF</code> is a hex literal.</p>`,
  tags: [
    { name: 'Enc_Word', type: 'DINT', dir: 'in', d: 'Bits 0–11 Gray code, bit 15 data valid' },
    { name: 'Win_Lo', type: 'DINT', dir: 'in', d: 'Window start, counts' },
    { name: 'Win_Hi', type: 'DINT', dir: 'in', d: 'Window end, counts' },
    { name: 'Position', type: 'DINT', dir: 'out', d: '0–4095 counts' },
    { name: 'Angle_Deg', type: 'REAL', dir: 'out', d: 'Degrees' },
    { name: 'Enc_Fault', type: 'BOOL', dir: 'out', d: 'Data valid bit off' },
    { name: 'In_Window', type: 'BOOL', dir: 'out', d: 'Position inside window' },
    { name: 'Gray', type: 'DINT', dir: 'int', d: 'Masked Gray code' },
    { name: 'Bin', type: 'DINT', dir: 'int', d: 'Decoded binary' },
    { name: 'Valid', type: 'BOOL', dir: 'int', d: 'Copy of bit 15' },
    { name: 'i', type: 'DINT', dir: 'int', d: 'Loop index' }],
  starter: `Valid := Enc_Word.[15];\nGray := Enc_Word AND 16#0FFF;\nBin := 0;\n`,
  hints: ['Start from Bin := 0 so no status bits sneak in, set Bin.[11] := Gray.[11], then FOR i := 10 TO 0 BY -1 DO Bin.[i] := Bin.[i + 1] XOR Gray.[i]. The loop must go downward, because each bit needs the one above it already decoded.', 'Write 360.0 and 4096.0 as REALs, or the division is done in integers and the angle loses its fraction. For the window, use AND when Win_Lo ≤ Win_Hi and OR when the window crosses zero.'],
  solution: `Valid := Enc_Word.[15];

IF Valid THEN
  // keep only the 12 Gray bits
  Gray := Enc_Word AND 16#0FFF;
  Bin := 0;
  Bin.[11] := Gray.[11];
  FOR i := 10 TO 0 BY -1 DO
    Bin.[i] := Bin.[i + 1] XOR Gray.[i];
  END_FOR;
  Position := Bin;
  Angle_Deg := Position * 360.0 / 4096.0;
END_IF;
Enc_Fault := NOT Valid;

// window, which may cross zero
IF Win_Lo <= Win_Hi THEN
  In_Window := Valid AND Position >= Win_Lo AND Position <= Win_Hi;
ELSE
  In_Window := Valid AND (Position >= Win_Lo OR Position <= Win_Hi);
END_IF;
`,
  tests: [
    { name: 'Decode across the turn, plain window', steps: [[1, { Enc_Word: g(0), Win_Lo: 1000, Win_Hi: 1100 }], [1, { Enc_Word: g(1) }], [1, { Enc_Word: g(1024) }], [1, { Enc_Word: g(1050) }], [1, { Enc_Word: g(2048) }], [1, { Enc_Word: g(4095) }]] },
    { name: 'Status bits set, data invalid holds, window across zero', hidden: true, steps: [[1, { Enc_Word: g(1000) | 8192, Win_Lo: 4000, Win_Hi: 100 }], [1, { Enc_Word: g(4000) | 4096 | 16384 }], [1, { Enc_Word: g(3) | 8192 }], [2, { Enc_Word: g(2500) & 4095 }], [1, { Enc_Word: g(100) }], [1, { Enc_Word: g(101) }], [1, { Enc_Word: g(3999) | 28672 }], [1, { Enc_Word: g(2731), Win_Lo: 2731, Win_Hi: 2731 }]] }]
},
// ---------------- 2026-12-06 ----------------
{
  id: 'reversing-starter', title: 'Reversing starter with anti-plug delay', diff: 'Medium', topics: ['Interlocks', 'Timers', 'Motor control'],
  desc: `<p>A transfer conveyor at a furnace exit can run forward or in reverse through a reversing starter. The two contactors must never both pull in, and the motor must never be <b>plugged</b> (switched straight into the other direction while it is still turning).</p>
<ul>
<li>The line is <b>OK</b> when <code>OL_OK</code> is TRUE and <code>Stop_PB</code> is not pressed. Whenever it is not OK, <code>Motor_Fwd</code> and <code>Motor_Rev</code> both go FALSE.</li>
<li><code>Fwd_PB</code> starts the motor forward and it seals in. <code>Rev_PB</code> starts it in reverse and it seals in. A start is accepted only while the motor is stopped and not coasting.</li>
<li>Pressing the other direction's button while the motor runs does nothing. You must stop first.</li>
<li>Pressing <code>Fwd_PB</code> and <code>Rev_PB</code> together starts nothing.</li>
<li>After the motor stops for any reason, it coasts for <b>3 s</b>. During that time <code>Coasting</code> is TRUE and every start is refused. If a button is still held when the coast ends, the motor starts in that direction.</li>
<li>At power-up the motor is not coasting.</li>
</ul>
<p class="note">Scan time is 100 ms. Time the coast-down with <code>Coast_Tmr</code> (TOFR, preset 3000 ms).</p>`,
  tags: [
    { name: 'Fwd_PB', type: 'BOOL', dir: 'in', d: 'Forward push button' },
    { name: 'Rev_PB', type: 'BOOL', dir: 'in', d: 'Reverse push button' },
    { name: 'Stop_PB', type: 'BOOL', dir: 'in', d: 'TRUE while pressed' },
    { name: 'OL_OK', type: 'BOOL', dir: 'in', d: 'Overload relay healthy' },
    { name: 'Motor_Fwd', type: 'BOOL', dir: 'out', d: 'Forward contactor' },
    { name: 'Motor_Rev', type: 'BOOL', dir: 'out', d: 'Reverse contactor' },
    { name: 'Coasting', type: 'BOOL', dir: 'out', d: 'Wait lamp: stopped but still turning' },
    { name: 'Coast_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TOFR, 3 s coast-down' }],
  starter: `Coast_Tmr.PRE := 3000;\n\n// seal-in for forward\nMotor_Fwd := (Fwd_PB OR Motor_Fwd) AND OL_OK AND NOT Stop_PB;\n`,
  hints: ['Each start branch needs the same guards: NOT the other button, NOT the other contactor, and NOT Coast_Tmr.DN. The seal-in branch (Motor_Fwd itself) skips them, then the whole thing is ANDed with OL_OK AND NOT Stop_PB.', 'Enable the TOFR with Motor_Fwd OR Motor_Rev. Its DN bit is on while the motor runs and stays on for 3 s after it stops, which is exactly the lockout. Coasting is DN AND NOT running.'],
  solution: `// forward: start only when stopped, not coasting, and only one button
Motor_Fwd := ((Fwd_PB AND NOT Rev_PB AND NOT Motor_Rev AND NOT Coast_Tmr.DN) OR Motor_Fwd)
             AND OL_OK AND NOT Stop_PB;

// reverse: same guards, mirrored
Motor_Rev := ((Rev_PB AND NOT Fwd_PB AND NOT Motor_Fwd AND NOT Coast_Tmr.DN) OR Motor_Rev)
             AND OL_OK AND NOT Stop_PB;

// off-delay: DN stays on for 3 s after the motor stops
Coast_Tmr.PRE := 3000;
Coast_Tmr.TimerEnable := Motor_Fwd OR Motor_Rev;
TOFR(Coast_Tmr);

Coasting := Coast_Tmr.DN AND NOT Motor_Fwd AND NOT Motor_Rev;
`,
  tests: [
    { name: 'Forward, reverse refused while running, stop, coast, reverse', dt: 100, steps: [[3, { OL_OK: true }], [2, { Fwd_PB: true }], [10, { Fwd_PB: false }], [4, { Rev_PB: true }], [6, { Rev_PB: false }], [3, { Stop_PB: true }], [6, { Stop_PB: false }], [4, { Rev_PB: true }], [6, { Rev_PB: false }], [30, {}], [4, { Rev_PB: true }], [10, { Rev_PB: false }]] },
    { name: 'Both buttons, overload trip, button held through the coast', hidden: true, dt: 100, steps: [[3, { OL_OK: true }], [6, { Fwd_PB: true, Rev_PB: true }], [5, { Rev_PB: false }], [8, { Fwd_PB: false }], [5, { OL_OK: false }], [5, { OL_OK: true }], [5, { Fwd_PB: true }], [5, { Fwd_PB: false, Rev_PB: true }], [7, {}], [15, {}], [5, { Rev_PB: false }], [5, { Stop_PB: true, Fwd_PB: true }], [5, { Stop_PB: false }], [10, {}], [15, {}], [5, { Fwd_PB: false }]] }]
},
{
  id: 'pump-runtime-equalize', title: 'Pump runtime equalization (3 pumps)', diff: 'Hard', topics: ['Arrays', 'Loops', 'Sequencing'],
  desc: `<p>A booster station has three identical pumps. The pressure controller asks for a number of pumps, <code>Demand</code>, and the PLC decides which ones run so that wear is spread out by run hours.</p>
<ul>
<li>Treat <code>Demand</code> below 0 as 0 and above 3 as 3.</li>
<li>A running pump that is not available (<code>Avail[i]</code> FALSE) stops at once.</li>
<li>While fewer pumps run than demanded, start the <b>available, stopped</b> pump with the <b>lowest</b> <code>Hours</code>. Ties go to the lower index. If no pump can start, stop trying.</li>
<li>While more pumps run than demanded, stop the <b>running</b> pump with the <b>highest</b> <code>Hours</code>. Ties go to the lower index.</li>
<li>A pump that is running and still needed <b>keeps running</b>, even if another pump now has fewer hours. Never swap pumps on hours alone.</li>
<li>All of this settles in one scan: a jump from 0 to 3 starts three pumps on the same scan.</li>
<li><code>Running</code> = number of pumps running. <code>Short</code> = TRUE when <code>Running</code> is less than the (clamped) demand.</li>
</ul>`,
  tags: [
    { name: 'Demand', type: 'DINT', dir: 'in', d: 'Pumps required' },
    { name: 'Avail', type: 'BOOL', dim: 3, dir: 'in', d: 'ARRAY[0..2] OF BOOL, pump available' },
    { name: 'Hours', type: 'DINT', dim: 3, dir: 'in', d: 'ARRAY[0..2] OF DINT, run hours' },
    { name: 'Run', type: 'BOOL', dim: 3, dir: 'out', d: 'ARRAY[0..2] OF BOOL, run commands' },
    { name: 'Running', type: 'DINT', dir: 'out', d: 'Pumps running' },
    { name: 'Short', type: 'BOOL', dir: 'out', d: 'Demand not met' },
    { name: 'D', type: 'DINT', dir: 'int', d: 'Clamped demand' },
    { name: 'Count', type: 'DINT', dir: 'int', d: 'Running count while working' },
    { name: 'Best', type: 'DINT', dir: 'int', d: 'Chosen pump, −1 = none' },
    { name: 'i', type: 'DINT', dir: 'int', d: 'Loop index' },
    { name: 'k', type: 'DINT', dir: 'int', d: 'Pass counter' }],
  starter: `D := Demand;\n// clamp D to 0..3 (no LIMIT in Logix ST)\n\nCount := 0;\nFOR i := 0 TO 2 DO\n  \nEND_FOR;\n`,
  hints: ['First pass: drop any Run[i] whose Avail[i] is FALSE, and count what is left. Then repeat at most 3 times: if Count &lt; D pick one pump to start, ELSIF Count &gt; D pick one to stop. Each pick is a FOR over 0..2 that remembers Best.', 'Start with Best := −1. In the search, take the first candidate when Best &lt; 0, and after that only replace it on a strict &lt; (or &gt; when stopping), so ties stay on the lower index. Only the start/stop passes change Run, so a running pump is never swapped just because its hours went up.'],
  solution: `// clamp the demand
D := Demand;
IF D < 0 THEN
  D := 0;
ELSIF D > 3 THEN
  D := 3;
END_IF;

// drop unavailable pumps and count the rest
Count := 0;
FOR i := 0 TO 2 DO
  IF NOT Avail[i] THEN
    Run[i] := 0;
  END_IF;
  IF Run[i] THEN
    Count := Count + 1;
  END_IF;
END_FOR;

// at most 3 changes per scan
FOR k := 1 TO 3 DO
  IF Count < D THEN
    // start the available, stopped pump with the fewest hours
    Best := -1;
    FOR i := 0 TO 2 DO
      IF Avail[i] AND NOT Run[i] THEN
        IF Best < 0 THEN
          Best := i;
        ELSIF Hours[i] < Hours[Best] THEN
          Best := i;
        END_IF;
      END_IF;
    END_FOR;
    IF Best >= 0 THEN
      Run[Best] := 1;
      Count := Count + 1;
    END_IF;
  ELSIF Count > D THEN
    // stop the running pump with the most hours
    Best := -1;
    FOR i := 0 TO 2 DO
      IF Run[i] THEN
        IF Best < 0 THEN
          Best := i;
        ELSIF Hours[i] > Hours[Best] THEN
          Best := i;
        END_IF;
      END_IF;
    END_FOR;
    Run[Best] := 0;
    Count := Count - 1;
  END_IF;
END_FOR;

Running := Count;
Short := Count < D;
`,
  tests: [
    { name: 'Stage up and down by hours', steps: [[1, { Avail: [true, true, true], Hours: [100, 50, 80], Demand: 0 }], [1, { Demand: 1 }], [1, { Demand: 2 }], [1, { Demand: 3 }], [1, { Demand: 2 }], [1, { Demand: 1 }], [1, { Demand: 0 }], [1, { Demand: 3 }]] },
    { name: 'No swapping on hours, failover, short, ties, clamp', hidden: true, steps: [[1, { Avail: [true, true, true], Hours: [50, 100, 80], Demand: 1 }], [2, { Hours: [120, 100, 80] }], [1, { Avail: [false, true, true] }], [1, { Avail: [true, true, true] }], [1, { Demand: 3, Avail: [true, false, true] }], [1, { Avail: [false, false, false] }], [1, { Avail: [true, true, true], Hours: [60, 60, 60], Demand: 1 }], [1, { Demand: 2 }], [1, { Demand: 1 }], [1, { Demand: 7 }], [1, { Demand: -2 }]] }]
},
// ---------------- 2026-12-07 ----------------
{
  id: 'valve-ao-output', title: 'Control valve output: % to 4–20 mA', diff: 'Easy', topics: ['Analog scaling', 'Clamping', 'Interlocks'],
  desc: `<p>A PID loop on a furnace gas train drives a control valve through an analog output card. Turn the PID output <code>CV_Pct</code> into the milliamp signal <code>Out_mA</code>.</p>
<ul>
<li>Clamp the command to 0–100 % first and show the result in <code>Cmd_Used</code>. The PID can wind past either end, so values like −5 or 130 do happen.</li>
<li><code>Clamped</code> is TRUE whenever <code>CV_Pct</code> is below 0 or above 100.</li>
<li>When <code>Interlock</code> is TRUE (for example a low-fire hold), force <code>Cmd_Used</code> to <b>0 %</b> (valve closed), whatever the PID asks for.</li>
<li><b>Direct acting</b> (<code>Reverse_Act</code> FALSE): 0 % → 4.0 mA, 100 % → 20.0 mA.</li>
<li><b>Reverse acting</b> (<code>Reverse_Act</code> TRUE, a fail-open valve): 0 % → 20.0 mA, 100 % → 4.0 mA.</li>
</ul>
<p class="note">Closed is always 0 % <i>command</i>. On a reverse-acting valve that is 20 mA, not 4 mA.</p>`,
  tags: [
    { name: 'CV_Pct', type: 'REAL', dir: 'in', d: 'PID output, %' },
    { name: 'Reverse_Act', type: 'BOOL', dir: 'in', d: 'TRUE for a reverse-acting valve' },
    { name: 'Interlock', type: 'BOOL', dir: 'in', d: 'Force the valve closed' },
    { name: 'Cmd_Used', type: 'REAL', dir: 'out', d: 'Command after clamp and interlock, %' },
    { name: 'Out_mA', type: 'REAL', dir: 'out', d: 'To the AO card' },
    { name: 'Clamped', type: 'BOOL', dir: 'out', d: 'CV_Pct was out of range' }],
  starter: `Cmd_Used := CV_Pct;\n\n// clamp, interlock, then scale\n`,
  hints: ['Do it in order: clamp with IF/ELSIF (Logix ST has no LIMIT), then apply the interlock to the percent, then scale.', '16 mA of span over 100 %: direct is 4.0 + Cmd_Used × 16.0 / 100.0, reverse is 20.0 − the same amount.'],
  solution: `Cmd_Used := CV_Pct;\nIF Cmd_Used < 0.0 THEN\n  Cmd_Used := 0.0;\nELSIF Cmd_Used > 100.0 THEN\n  Cmd_Used := 100.0;\nEND_IF;\nClamped := (CV_Pct < 0.0) OR (CV_Pct > 100.0);\n\nIF Interlock THEN\n  Cmd_Used := 0.0;\nEND_IF;\n\nIF Reverse_Act THEN\n  Out_mA := 20.0 - Cmd_Used * 16.0 / 100.0;\nELSE\n  Out_mA := 4.0 + Cmd_Used * 16.0 / 100.0;\nEND_IF;\n`,
  tests: [
    { name: 'Direct and reverse acting', steps: [[1, { CV_Pct: 0.0 }], [1, { CV_Pct: 25.0 }], [1, { CV_Pct: 50.0 }], [1, { CV_Pct: 100.0 }], [1, { Reverse_Act: true, CV_Pct: 25.0 }], [1, { CV_Pct: 75.0 }]] },
    { name: 'Wound-up PID and interlock on a reverse valve', hidden: true, steps: [[1, { CV_Pct: 130.0 }], [1, { CV_Pct: -5.0 }], [1, { CV_Pct: 12.5 }], [1, { Interlock: true, CV_Pct: 60.0 }], [1, { Reverse_Act: true, CV_Pct: 130.0 }], [1, { Interlock: false }], [1, { CV_Pct: -20.0 }], [1, { CV_Pct: 37.5 }]] }]
},
{
  id: 'compressor-anti-short-cycle', title: 'Air compressor with anti-short-cycle timers', diff: 'Medium', topics: ['Hysteresis', 'Timers', 'Interlocks'],
  desc: `<p>A plant-air compressor runs on pressure. Frequent starts overheat the motor, so it needs a minimum run time and a minimum off time.</p>
<ul>
<li><b>Demand</b> (<code>Demand</code>) turns on when <code>Pressure_PSI</code> is <b>90.0 or less</b> and off when it is <b>110.0 or more</b>. In between it holds.</li>
<li><b>Minimum off time 5 s:</b> once the compressor stops, for any reason, it may not start again until it has been off for 5 s. This also applies at power-up: the compressor is off when the controller starts, so the first start waits 5 s.</li>
<li><b>Minimum run time 4 s:</b> once started, it keeps running for at least 4 s even if demand goes away.</li>
<li><code>Auto_Sel</code> FALSE stops the compressor at once, even inside the minimum run time, and stops it from starting.</li>
<li>Start: <code>Auto_Sel</code> AND <code>Demand</code> AND the off time is done. Stop: <code>Auto_Sel</code> FALSE, or no demand AND the run time is done.</li>
<li><code>Restart_Wait</code> lights while the compressor is in auto with demand but is held off by the off timer.</li>
<li><code>Starts</code> adds 1 for every start.</li>
</ul>
<p class="note">Scan time is 250 ms.</p>`,
  tags: [
    { name: 'Auto_Sel', type: 'BOOL', dir: 'in', d: 'Selector in Auto' },
    { name: 'Pressure_PSI', type: 'REAL', dir: 'in', d: 'Receiver pressure' },
    { name: 'Comp_Run', type: 'BOOL', dir: 'out', d: 'Starter output' },
    { name: 'Demand', type: 'BOOL', dir: 'out', d: 'Pressure demand with hysteresis' },
    { name: 'Restart_Wait', type: 'BOOL', dir: 'out', d: 'Held off by the off timer' },
    { name: 'Starts', type: 'DINT', dir: 'out', d: 'Starts since power-up' },
    { name: 'Off_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, 5 s minimum off' },
    { name: 'Run_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, 4 s minimum run' }],
  starter: `IF Pressure_PSI <= 90.0 THEN\n  Demand := 1;\nELSIF Pressure_PSI >= 110.0 THEN\n  Demand := 0;\nEND_IF;\n\nOff_Tmr.PRE := 5000;\nRun_Tmr.PRE := 4000;\n`,
  hints: ['Two TONRs on opposite conditions: Off_Tmr times while NOT Comp_Run and Run_Tmr times while Comp_Run. Each resets the moment the compressor changes state.', 'Write the run logic as IF NOT Auto_Sel … ELSIF Comp_Run (check for a stop) … ELSIF (check for a start). Count the start in the same branch that sets Comp_Run.'],
  solution: `IF Pressure_PSI <= 90.0 THEN\n  Demand := 1;\nELSIF Pressure_PSI >= 110.0 THEN\n  Demand := 0;\nEND_IF;\n\nOff_Tmr.PRE := 5000;\nOff_Tmr.TimerEnable := NOT Comp_Run;\nTONR(Off_Tmr);\n\nRun_Tmr.PRE := 4000;\nRun_Tmr.TimerEnable := Comp_Run;\nTONR(Run_Tmr);\n\nIF NOT Auto_Sel THEN\n  Comp_Run := 0;\nELSIF Comp_Run THEN\n  IF NOT Demand AND Run_Tmr.DN THEN\n    Comp_Run := 0;\n  END_IF;\nELSIF Demand AND Off_Tmr.DN THEN\n  Comp_Run := 1;\n  Starts := Starts + 1;\nEND_IF;\n\nRestart_Wait := Auto_Sel AND Demand AND NOT Comp_Run AND NOT Off_Tmr.DN;\n`,
  tests: [
    { name: 'Power-up wait, hysteresis, restart', dt: 250, steps: [[8, { Auto_Sel: true, Pressure_PSI: 80.0 }], [20, {}], [8, { Pressure_PSI: 100.0 }], [8, { Pressure_PSI: 112.0 }], [12, { Pressure_PSI: 100.0 }], [8, { Pressure_PSI: 88.0 }]] },
    { name: 'Short-cycling pressure and Auto off', hidden: true, dt: 250, steps: [[26, { Auto_Sel: true, Pressure_PSI: 80.0 }], [4, { Pressure_PSI: 115.0 }], [12, {}], [4, { Pressure_PSI: 85.0 }], [18, {}], [4, { Auto_Sel: false }], [4, { Auto_Sel: true }], [24, {}]] }]
},
// ---------------- 2026-12-08 ----------------
{
  id: 'comm-heartbeat-watchdog', title: 'Comms heartbeat watchdog', diff: 'Medium', topics: ['Comms', 'Timers', 'Alarms'],
  desc: `<p>A remote I/O PLC on a pump skid sends a heartbeat counter, <code>Remote_HB</code>, over EtherNet/IP. The remote PLC adds 1 to it about once a second. If the value stops changing, the data from that PLC is stale and the skid must be treated as lost.</p>
<ul>
<li><code>HB_Stale</code> is TRUE when <code>Remote_HB</code> has not changed for <b>2.0 s</b>. Any change counts, in either direction: the counter wraps from 32767 to −32768, and it goes back to 0 when the remote PLC restarts.</li>
<li>The moment <code>HB_Stale</code> turns on, latch <code>Comm_Fault</code> and add 1 to <code>Fault_Count</code>. Count each fault <b>once</b>, not once per scan.</li>
<li><code>Comm_Fault</code> stays on after the heartbeat comes back. <code>Reset_PB</code> clears it, but only while the heartbeat is healthy (<code>HB_Stale</code> FALSE). A reset while the data is still stale does nothing.</li>
</ul>
<p class="note">Remember the last value in <code>Last_HB</code> to see a change. Scan time is 200 ms.</p>`,
  tags: [
    { name: 'Remote_HB', type: 'DINT', dir: 'in', d: 'Heartbeat counter from the remote PLC' },
    { name: 'Reset_PB', type: 'BOOL', dir: 'in', d: 'Fault reset' },
    { name: 'HB_Stale', type: 'BOOL', dir: 'out', d: 'No change for 2 s (live, not latched)' },
    { name: 'Comm_Fault', type: 'BOOL', dir: 'out', d: 'Latched comms fault' },
    { name: 'Fault_Count', type: 'DINT', dir: 'out', d: 'Comms faults since power-up' },
    { name: 'Last_HB', type: 'DINT', dir: 'int', d: 'Heartbeat value last scan' },
    { name: 'HB_Changed', type: 'BOOL', dir: 'int', d: 'Heartbeat changed this scan' },
    { name: 'Stale_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, 2 s' }],
  starter: `HB_Changed := Remote_HB <> Last_HB;\n\nStale_Tmr.PRE := 2000;\n`,
  hints: ['Compare with <> (not >), then copy Remote_HB into Last_HB. A TONR enabled by NOT HB_Changed resets every time the counter moves, so its DN bit means "no change for 2 s".', 'Latch the fault with IF HB_Stale AND NOT Comm_Fault: that is true for exactly one scan, which is where the count goes.'],
  solution: `HB_Changed := Remote_HB <> Last_HB;\nLast_HB := Remote_HB;\n\nStale_Tmr.PRE := 2000;\nStale_Tmr.TimerEnable := NOT HB_Changed;\nTONR(Stale_Tmr);\nHB_Stale := Stale_Tmr.DN;\n\nIF HB_Stale AND NOT Comm_Fault THEN\n  Comm_Fault := 1;\n  Fault_Count := Fault_Count + 1;\nEND_IF;\n\nIF Reset_PB AND NOT HB_Stale THEN\n  Comm_Fault := 0;\nEND_IF;\n`,
  tests: [
    { name: 'Healthy, lost, reset refused, then reset', dt: 200, steps: [[5, { Remote_HB: 1 }], [5, { Remote_HB: 2 }], [5, { Remote_HB: 3 }], [5, { Remote_HB: 4 }], [15, {}], [5, { Reset_PB: true }], [5, { Reset_PB: false, Remote_HB: 5 }], [5, { Remote_HB: 6 }], [4, { Remote_HB: 7, Reset_PB: true }], [4, { Remote_HB: 8, Reset_PB: false }]] },
    { name: 'Wrap and restart to 0, short gap, one count per fault', hidden: true, dt: 200, steps: [[5, { Remote_HB: 32766 }], [8, { Remote_HB: 32767 }], [8, { Remote_HB: -32768 }], [8, { Remote_HB: 5 }], [8, { Remote_HB: 0 }], [8, { Remote_HB: 1 }], [20, {}], [5, { Remote_HB: 2, Reset_PB: true }], [5, { Remote_HB: 3, Reset_PB: false }], [15, {}], [5, { Remote_HB: 4 }]] }]
},
{
  id: 'guaranteed-soak', title: 'Furnace guaranteed soak (all thermocouples in band)', diff: 'Hard', topics: ['Process', 'Arrays', 'Timers'],
  desc: `<p>A heat-treat recipe calls for a 2-hour soak at temperature, but the soak only counts while <b>every</b> load thermocouple is inside the band around setpoint. This is a <i>guaranteed soak</i>: when any thermocouple drifts out, the soak clock pauses (it does not restart), and it carries on when they are all back in band.</p>
<p>The furnace has four load thermocouples in <code>TC[0..3]</code>. For practice, the soak time <code>Soak_Time</code> is in seconds. The routine runs in a <b>100 ms periodic task</b>, so each scan is exactly 100 ms.</p>
<ul>
<li><code>Worst_Dev</code> is the largest |<code>TC[i]</code> − <code>Setpoint</code>| of the four, every scan.</li>
<li><code>In_Band</code> is TRUE when every thermocouple is within <code>Setpoint</code> ± <code>Band</code>, edges included.</li>
<li>A <b>rising edge</b> of <code>Start</code> begins a cycle: <code>Active</code> TRUE, <code>Soak_Done</code> FALSE, <code>Soak_ms</code> 0. Holding <code>Start</code> on does not restart the cycle. Handle <code>Start</code> first in the scan.</li>
<li>Every scan that <code>Active</code> and <code>In_Band</code> are both TRUE, add 100 to <code>Soak_ms</code>. Out of band, <code>Soak_ms</code> holds.</li>
<li>When <code>Soak_ms</code> reaches <code>Soak_Time</code> × 1000, clamp it there, set <code>Soak_Done</code> (it stays on until the next start) and turn <code>Active</code> off.</li>
<li><code>Abort</code> turns <code>Active</code> off and leaves <code>Soak_ms</code> where it is. It wins over a start in the same scan.</li>
<li><code>Holdback</code> is TRUE while the cycle is active, the soak has started (<code>Soak_ms</code> &gt; 0) and the load is out of band.</li>
</ul>`,
  tags: [
    { name: 'TC', type: 'REAL', dim: 4, dir: 'in', d: 'ARRAY[0..3] OF REAL, load thermocouples, °F' },
    { name: 'Setpoint', type: 'REAL', dir: 'in', d: 'Soak setpoint, °F' },
    { name: 'Band', type: 'REAL', dir: 'in', d: 'Allowed deviation, ± °F' },
    { name: 'Soak_Time', type: 'DINT', dir: 'in', d: 'Required soak, s' },
    { name: 'Start', type: 'BOOL', dir: 'in', d: 'Cycle start (rising edge)' },
    { name: 'Abort', type: 'BOOL', dir: 'in', d: 'Abort the cycle' },
    { name: 'Active', type: 'BOOL', dir: 'out', d: 'Cycle running' },
    { name: 'In_Band', type: 'BOOL', dir: 'out', d: 'All four TCs in band' },
    { name: 'Holdback', type: 'BOOL', dir: 'out', d: 'Soak paused, load out of band' },
    { name: 'Soak_Done', type: 'BOOL', dir: 'out', d: 'Soak complete' },
    { name: 'Soak_ms', type: 'DINT', dir: 'out', d: 'Soak time accumulated, ms' },
    { name: 'Worst_Dev', type: 'REAL', dir: 'out', d: 'Largest deviation from setpoint, °F' },
    { name: 'Start_Prev', type: 'BOOL', dir: 'int', d: 'Start last scan' },
    { name: 'Dev', type: 'REAL', dir: 'int', d: 'Scratch' },
    { name: 'i', type: 'DINT', dir: 'int', d: 'Loop index' }],
  starter: `IF Start AND NOT Start_Prev THEN\n  // new cycle\nEND_IF;\nStart_Prev := Start;\n\nFOR i := 0 TO 3 DO\n  // deviation of TC[i]\nEND_FOR;\n`,
  hints: ['Before the loop set In_Band := 1 and Worst_Dev := 0.0. In the loop take the absolute deviation (IF Dev < 0.0 THEN Dev := -Dev), keep the largest, and clear In_Band if Dev > Band. The loop must cover all four: 0 TO 3.', 'Only add time inside IF Active AND In_Band. Never write Soak_ms := 0 when the load leaves the band. That is the whole point of a guaranteed soak: it pauses, it does not restart.'],
  solution: `IF Start AND NOT Start_Prev THEN\n  Active := 1;\n  Soak_Done := 0;\n  Soak_ms := 0;\nEND_IF;\nStart_Prev := Start;\nIF Abort THEN\n  Active := 0;\nEND_IF;\n\nIn_Band := 1;\nWorst_Dev := 0.0;\nFOR i := 0 TO 3 DO\n  Dev := TC[i] - Setpoint;\n  IF Dev < 0.0 THEN\n    Dev := -Dev;\n  END_IF;\n  IF Dev > Worst_Dev THEN\n    Worst_Dev := Dev;\n  END_IF;\n  IF Dev > Band THEN\n    In_Band := 0;\n  END_IF;\nEND_FOR;\n\nIF Active AND In_Band THEN\n  Soak_ms := Soak_ms + 100;\nEND_IF;\nIF Active AND (Soak_ms >= Soak_Time * 1000) THEN\n  Soak_ms := Soak_Time * 1000;\n  Soak_Done := 1;\n  Active := 0;\nEND_IF;\n\nHoldback := Active AND NOT In_Band AND (Soak_ms > 0);\n`,
  tests: [
    { name: 'Heat up, soak, done', dt: 100, steps: [[3, { Setpoint: 1000.0, Band: 10.0, Soak_Time: 2, TC: [900.0, 910.0, 905.0, 920.0] }], [2, { Start: true }], [3, { Start: false }], [5, { TC: [995.0, 1000.0, 1005.0, 998.0] }], [10, {}], [10, {}]] },
    { name: 'Pause not restart, band edges, TC[3], held Start, abort', hidden: true, dt: 100, steps: [[2, { Setpoint: 1000.0, Band: 10.0, Soak_Time: 2, TC: [980.0, 980.0, 980.0, 980.0], Start: true }], [5, { TC: [990.0, 1010.0, 1000.0, 1000.0] }], [4, { TC: [990.0, 1010.0, 1000.0, 989.5] }], [5, { TC: [1000.0, 1000.0, 1000.0, 1000.0] }], [3, { Abort: true }], [2, { Abort: false, Start: false }], [2, { Start: true, TC: [1011.0, 1000.0, 1000.0, 1000.0] }], [25, { TC: [1000.0, 1000.0, 1000.0, 1000.0] }], [5, { TC: [900.0, 1000.0, 1000.0, 1000.0] }]] }]
},
// ---------------- 2026-12-09 ----------------
{
  id: 'split-range-output', title: 'Split-range heat / cool valves', diff: 'Easy', topics: ['Process control', 'Analog scaling', 'Clamping'],
  desc: `<p>One temperature PID on a jacketed process skid drives two valves: cooling water on the low half of its output and steam on the high half. This is <b>split range</b>. Turn the PID output <code>CV_Pct</code> into the two valve positions.</p>
<ul>
<li><b>Cooling</b> (<code>Cool_Pct</code>): 100 % open at <code>CV_Pct</code> = 0, closing in a straight line to 0 % at 40.</li>
<li><b>Heating</b> (<code>Heat_Pct</code>): 0 % at <code>CV_Pct</code> = 60, opening in a straight line to 100 % at 100.</li>
<li>From <b>40 to 60</b>, edges included, both valves are closed and <code>In_Gap</code> is TRUE. The gap keeps the skid from heating and cooling at the same time.</li>
<li>The PID can wind past either end (−10 or 120, say). Each valve position must always stay in 0–100 %.</li>
<li>When <code>Enable</code> is FALSE, both valves are 0 % and <code>In_Gap</code> is FALSE.</li>
</ul>`,
  tags: [
    { name: 'Enable', type: 'BOOL', dir: 'in', d: 'Temperature control on' },
    { name: 'CV_Pct', type: 'REAL', dir: 'in', d: 'PID output, %' },
    { name: 'Cool_Pct', type: 'REAL', dir: 'out', d: 'Cooling water valve, % open' },
    { name: 'Heat_Pct', type: 'REAL', dir: 'out', d: 'Steam valve, % open' },
    { name: 'In_Gap', type: 'BOOL', dir: 'out', d: 'Enabled, both valves closed' }],
  starter: `Cool_Pct := 0.0;\nHeat_Pct := 0.0;\n\n// open only the valve that CV_Pct calls for\n`,
  hints: ['Start each scan with both valves at 0.0. Then only the IF branch that applies has to write a position, and the gap and the disabled case take care of themselves.', 'Each valve goes through its full 100 % over 40 % of CV, so the slope is 2.5. Cooling is (40.0 − CV_Pct) × 2.5. Clamp both at 100.0.'],
  solution: `Cool_Pct := 0.0;\nHeat_Pct := 0.0;\n\nIF Enable THEN\n  IF CV_Pct < 40.0 THEN\n    Cool_Pct := (40.0 - CV_Pct) * 2.5;\n  ELSIF CV_Pct > 60.0 THEN\n    Heat_Pct := (CV_Pct - 60.0) * 2.5;\n  END_IF;\nEND_IF;\n\nIF Cool_Pct > 100.0 THEN\n  Cool_Pct := 100.0;\nEND_IF;\nIF Heat_Pct > 100.0 THEN\n  Heat_Pct := 100.0;\nEND_IF;\n\nIn_Gap := Enable AND (CV_Pct >= 40.0) AND (CV_Pct <= 60.0);\n`,
  tests: [
    { name: 'Sweep from full cooling to full heating', steps: [[1, { Enable: true, CV_Pct: 0.0 }], [1, { CV_Pct: 20.0 }], [1, { CV_Pct: 50.0 }], [1, { CV_Pct: 80.0 }], [1, { CV_Pct: 100.0 }]] },
    { name: 'Wound-up PID, gap edges, disable while open', hidden: true, steps: [[1, { Enable: true, CV_Pct: -10.0 }], [1, { CV_Pct: 120.0 }], [1, { CV_Pct: 40.0 }], [1, { CV_Pct: 39.0 }], [1, { CV_Pct: 60.0 }], [1, { CV_Pct: 61.0 }], [1, { CV_Pct: 90.0 }], [1, { Enable: false }], [1, { CV_Pct: 50.0 }], [1, { CV_Pct: 10.0 }], [1, { Enable: true }], [1, { CV_Pct: 75.0 }]] }]
},
{
  id: 'sorter-divert-queue', title: 'Divert long boxes by encoder position', diff: 'Hard', topics: ['Conveyors', 'Tracking', 'Arrays', 'Motion'],
  desc: `<p>A photo-eye measures each box on a conveyor, and a pusher further downstream diverts the long ones. Several boxes can be between the eye and the pusher at once, so keep a <b>queue</b> of encoder positions where the pusher must fire.</p>
<p><code>Enc</code> is the belt encoder count. It only goes up (or holds, when the belt stops). Do this every scan, in this order:</p>
<ol>
<li><b>Reset:</b> while <code>Reset_PB</code> is on, clear <code>Queue_Full</code>. It clears nothing else.</li>
<li><b>Front of a box:</b> when <code>Eye</code> goes from FALSE to TRUE, remember the encoder count.</li>
<li><b>Back of a box:</b> when <code>Eye</code> goes from TRUE to FALSE, set <code>Box_Len</code> to the counts since the front. It holds until the next box.</li>
<li><b>Queue it:</b> if that <code>Box_Len</code> is <code>Long_Min</code> or more, the target is the current <code>Enc</code> + <code>Divert_Dist</code>. Add it to the queue and add 1 to <code>Pending</code>. If 8 are already pending, throw the new target away and latch <code>Queue_Full</code> instead.</li>
<li><b>Fire:</b> if anything is pending and <code>Enc</code> has <b>reached or passed</b> the oldest target, turn <code>Divert</code> on for this scan, remove that target (<code>Pending</code> goes down by 1) and add 1 to <code>Diverted</code>. Remove at most one target per scan. Otherwise <code>Divert</code> is FALSE.</li>
</ol>
<p class="note">The belt can move many counts in one scan. Once boxes are in the queue they come out oldest first, and the line runs all day, so the queue slots must be reused. <code>Queue</code> is yours to lay out as you like.</p>`,
  tags: [
    { name: 'Eye', type: 'BOOL', dir: 'in', d: 'Photo-eye, TRUE while a box blocks it' },
    { name: 'Enc', type: 'DINT', dir: 'in', d: 'Belt encoder count' },
    { name: 'Long_Min', type: 'DINT', dir: 'in', d: 'Shortest box to divert, counts' },
    { name: 'Divert_Dist', type: 'DINT', dir: 'in', d: 'Eye to pusher, counts (always above 0)' },
    { name: 'Reset_PB', type: 'BOOL', dir: 'in', d: 'Clears Queue_Full' },
    { name: 'Box_Len', type: 'DINT', dir: 'out', d: 'Length of the last box, counts' },
    { name: 'Pending', type: 'DINT', dir: 'out', d: 'Boxes waiting to be diverted' },
    { name: 'Divert', type: 'BOOL', dir: 'out', d: 'Fire the pusher (one scan)' },
    { name: 'Diverted', type: 'DINT', dir: 'out', d: 'Boxes diverted' },
    { name: 'Queue_Full', type: 'BOOL', dir: 'out', d: 'A long box was missed' },
    { name: 'Queue', type: 'DINT', dim: 8, dir: 'int', d: 'ARRAY[0..7] OF DINT, target positions' },
    { name: 'Head', type: 'DINT', dir: 'int', d: 'Slot of the oldest target' },
    { name: 'Tail', type: 'DINT', dir: 'int', d: 'Next free slot' },
    { name: 'Front_Enc', type: 'DINT', dir: 'int', d: 'Encoder at the front of the box' },
    { name: 'Eye_Prev', type: 'BOOL', dir: 'int', d: 'Eye last scan' },
    { name: 'Box_Out', type: 'BOOL', dir: 'int', d: 'Back of a box this scan' }],
  starter: `IF Eye AND NOT Eye_Prev THEN\n  Front_Enc := Enc;\nEND_IF;\nBox_Out := NOT Eye AND Eye_Prev;\nEye_Prev := Eye;\n\n// measure, queue, fire\n`,
  hints: ['Use Queue as a ring buffer: write at Tail, read at Head, and move each one on with (x + 1) MOD 8 so it wraps from 7 back to 0. Pending tells you whether it is empty (0) or full (8).', 'Fire on Pending > 0 AND Enc >= Queue[Head]. Testing for = misses the box whenever the belt jumps past the exact count between scans.'],
  solution: `IF Reset_PB THEN\n  Queue_Full := 0;\nEND_IF;\n\nIF Eye AND NOT Eye_Prev THEN\n  Front_Enc := Enc;\nEND_IF;\nBox_Out := NOT Eye AND Eye_Prev;\nEye_Prev := Eye;\n\nIF Box_Out THEN\n  Box_Len := Enc - Front_Enc;\n  IF Box_Len >= Long_Min THEN\n    IF Pending >= 8 THEN\n      Queue_Full := 1;\n    ELSE\n      Queue[Tail] := Enc + Divert_Dist;\n      Tail := (Tail + 1) MOD 8;\n      Pending := Pending + 1;\n    END_IF;\n  END_IF;\nEND_IF;\n\nDivert := 0;\nIF Pending > 0 THEN\n  IF Enc >= Queue[Head] THEN\n    Divert := 1;\n    Head := (Head + 1) MOD 8;\n    Pending := Pending - 1;\n    Diverted := Diverted + 1;\n  END_IF;\nEND_IF;\n`,
  tests: (() => {
    const box = (start, len, more) => [[1, { Enc: start, Eye: true, ...more }], [1, { Enc: start + len, Eye: false }]];
    const run = (n, start, pitch, len) => Array.from({ length: n }, (_, k) => box(start + k * pitch, len)).flat();
    return [
      { name: 'Long, short, long', steps: [[1, { Long_Min: 100, Divert_Dist: 500 }], ...box(1000, 120), ...box(1200, 60), ...box(1400, 150), [1, { Enc: 1600 }], [1, { Enc: 1620 }], [1, { Enc: 1700 }], [1, { Enc: 2050 }], [1, { Enc: 2100 }]] },
      { name: 'Length limits, stopped belt, jump past two targets', hidden: true, steps: [[1, { Long_Min: 100, Divert_Dist: 400 }], ...box(1000, 100), ...box(1150, 99), ...box(1300, 101), [3, {}], [1, { Enc: 1499 }], [1, { Enc: 1503 }], [3, {}], ...box(1600, 130), [1, { Enc: 1795 }], [1, { Enc: 2500 }], [1, {}], [1, {}]] },
      { name: 'Twenty boxes, several in transit', hidden: true, steps: [[1, { Long_Min: 100, Divert_Dist: 500 }], ...run(20, 1000, 200, 120), [1, { Enc: 5200 }], [1, { Enc: 5400 }], [1, { Enc: 5600 }], [1, { Enc: 5800 }]] },
      { name: 'Queue full, reset, then drain in order', hidden: true, steps: [[1, { Long_Min: 100, Divert_Dist: 5000 }], ...run(9, 1000, 200, 120), [2, { Reset_PB: true }], [1, { Reset_PB: false }], ...box(2900, 150), [1, { Reset_PB: true }], [1, { Reset_PB: false, Enc: 6110 }], [1, { Enc: 6125 }], ...box(6200, 110), [1, { Enc: 7525 }], [8, {}], [1, { Enc: 11300 }], [1, { Enc: 11310 }]] }];
  })()
},
{
  id: 'furnace-door-interlock', title: 'Furnace door interlocks (hold-to-run)', diff: 'Easy', topics: ['Interlocks', 'Furnaces', 'Logic'],
  desc: `<p>A batch furnace has a hydraulic door with an open and a close limit switch. The operator moves it with two hold-to-run buttons. Write the interlocks.</p>
<ul>
<li><code>Door_Fault</code> is TRUE when <code>Door_Open_LS</code> and <code>Door_Closed_LS</code> are both on. A door cannot be open and closed at once, so a switch has failed.</li>
<li><code>Door_Permit</code> is TRUE when the burners are off (<code>Burner_On</code> is FALSE) <b>and</b> <code>Furnace_Temp</code> is below 400.0 °F. At exactly 400.0 the door stays shut.</li>
<li><code>Open_Sol</code> is TRUE while <code>Open_PB</code> is held, <code>Close_PB</code> is not, the door is permitted, it is not already fully open, and there is no door fault.</li>
<li><code>Close_Sol</code> is TRUE while <code>Close_PB</code> is held, <code>Open_PB</code> is not, it is not already fully closed, and there is no door fault. Closing needs no permit: shutting a hot furnace is always safe.</li>
<li><code>Heat_Permit</code> is TRUE only when the door is proven closed: <code>Door_Closed_LS</code> on and no door fault.</li>
</ul>
<p class="note">If both buttons are pressed, neither solenoid fires.</p>`,
  tags: [
    { name: 'Open_PB', type: 'BOOL', dir: 'in', d: 'Hold to open' },
    { name: 'Close_PB', type: 'BOOL', dir: 'in', d: 'Hold to close' },
    { name: 'Door_Open_LS', type: 'BOOL', dir: 'in', d: 'Door fully open' },
    { name: 'Door_Closed_LS', type: 'BOOL', dir: 'in', d: 'Door fully closed' },
    { name: 'Burner_On', type: 'BOOL', dir: 'in', d: 'Any burner firing' },
    { name: 'Furnace_Temp', type: 'REAL', dir: 'in', d: 'Chamber temperature, °F' },
    { name: 'Door_Fault', type: 'BOOL', dir: 'out', d: 'Both limit switches on' },
    { name: 'Door_Permit', type: 'BOOL', dir: 'out', d: 'Safe to open' },
    { name: 'Open_Sol', type: 'BOOL', dir: 'out', d: 'Door open valve' },
    { name: 'Close_Sol', type: 'BOOL', dir: 'out', d: 'Door close valve' },
    { name: 'Heat_Permit', type: 'BOOL', dir: 'out', d: 'Burners may fire' }],
  starter: `Door_Fault := Door_Open_LS AND Door_Closed_LS;\n\n// permits and solenoids\n`,
  hints: ['Each output is a single Boolean assignment. Work out Door_Fault and Door_Permit first, then use them in the solenoid lines.', 'Use a strict &lt; for the temperature. Each solenoid needs AND NOT of the other button and AND NOT of its own end limit, or it keeps pushing against the stop.'],
  solution: `Door_Fault := Door_Open_LS AND Door_Closed_LS;\nDoor_Permit := NOT Burner_On AND (Furnace_Temp < 400.0);\n\nOpen_Sol := Open_PB AND NOT Close_PB AND Door_Permit AND NOT Door_Open_LS AND NOT Door_Fault;\nClose_Sol := Close_PB AND NOT Open_PB AND NOT Door_Closed_LS AND NOT Door_Fault;\n\nHeat_Permit := Door_Closed_LS AND NOT Door_Fault;\n`,
  tests: [
    { name: 'Open the door, then close it', steps: [[1, { Door_Closed_LS: true, Furnace_Temp: 350.0 }], [1, { Open_PB: true }], [1, { Door_Closed_LS: false }], [1, { Door_Open_LS: true }], [1, { Open_PB: false, Close_PB: true }], [1, { Door_Open_LS: false }], [1, { Door_Closed_LS: true }], [1, { Close_PB: false, Burner_On: true }]] },
    { name: 'Hot or firing, both buttons, failed switch', hidden: true, steps: [[1, { Door_Closed_LS: true, Furnace_Temp: 400.0, Open_PB: true }], [1, { Furnace_Temp: 399.5 }], [1, { Burner_On: true }], [1, { Burner_On: false, Close_PB: true }], [1, { Close_PB: false, Door_Closed_LS: false }], [1, { Open_PB: false, Close_PB: true, Furnace_Temp: 1200.0 }], [1, { Door_Open_LS: true, Door_Closed_LS: true }], [1, { Close_PB: false, Open_PB: true, Furnace_Temp: 100.0 }], [1, { Door_Open_LS: false }]] }]
},
{
  id: 'auto-restart-attempts', title: 'Pump auto-restart with attempt limit', diff: 'Medium', topics: ['Motors', 'Timers', 'Alarms', 'Edge detection'],
  desc: `<p>A remote booster pump trips now and then on a drive fault that clears by itself. Rather than call someone out every time, let it restart on its own, but only a few times. Do this every scan, in this order:</p>
<ol>
<li><b>Good run:</b> <code>Good_Tmr</code> (TONR, 10 s) times while <code>Motor_Run</code> (from last scan) is on. When it is done, set <code>Attempts</code> back to 0: the pump has proved itself.</li>
<li><b>Trip:</b> when <code>Fault</code> goes from FALSE to TRUE and <code>Lockout</code> is off, set <code>Tripped</code>, add 1 to <code>Attempts</code>, and if <code>Attempts</code> has reached 3, set <code>Lockout</code>. A fault that stays on counts once.</li>
<li><b>Restart delay:</b> <code>Restart_Tmr</code> (TONR, 5 s) times while <code>Tripped</code> is on, <code>Fault</code> is off and <code>Lockout</code> is off. When it is done, clear <code>Tripped</code>. If the fault comes back during the delay, the delay starts over once it clears.</li>
<li><b>Reset:</b> while <code>Reset_PB</code> is on and <code>Fault</code> is off, clear <code>Lockout</code> and <code>Tripped</code>, and set <code>Attempts</code> to 0.</li>
<li><b>Outputs:</b> <code>Motor_Run</code> = <code>Run_Cmd</code> and no <code>Fault</code>, not <code>Tripped</code>, not <code>Lockout</code>. <code>Restart_Wait</code> = <code>Tripped</code> and not <code>Lockout</code>.</li>
</ol>
<p class="note">A fault while locked out is not counted. Lockout needs a person: only Reset_PB clears it.</p>`,
  tags: [
    { name: 'Run_Cmd', type: 'BOOL', dir: 'in', d: 'Run request' },
    { name: 'Fault', type: 'BOOL', dir: 'in', d: 'Drive fault active' },
    { name: 'Reset_PB', type: 'BOOL', dir: 'in', d: 'Operator reset' },
    { name: 'Motor_Run', type: 'BOOL', dir: 'out', d: 'Run the pump' },
    { name: 'Restart_Wait', type: 'BOOL', dir: 'out', d: 'Waiting to restart by itself' },
    { name: 'Attempts', type: 'DINT', dir: 'out', d: 'Trips since the last good run or reset' },
    { name: 'Lockout', type: 'BOOL', dir: 'out', d: 'Too many trips, needs a reset' },
    { name: 'Tripped', type: 'BOOL', dir: 'int', d: 'Stopped by a trip' },
    { name: 'Fault_Prev', type: 'BOOL', dir: 'int', d: 'Fault last scan' },
    { name: 'Restart_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, 5 s' },
    { name: 'Good_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, 10 s' }],
  starter: `// good run timer first\n\nIF Fault AND NOT Fault_Prev AND NOT Lockout THEN\n  // count the trip\nEND_IF;\nFault_Prev := Fault;\n\nRestart_Tmr.PRE := 5000;\n// restart delay, reset, outputs\n`,
  hints: ['Edge-detect the fault with Fault_Prev, and update Fault_Prev every scan, outside the IF, so it keeps tracking even while locked out.', 'Enable Restart_Tmr with Tripped AND NOT Fault AND NOT Lockout. A TONR resets the moment its enable drops, so a fault during the delay restarts it for free.'],
  solution: `Good_Tmr.PRE := 10000;\nGood_Tmr.TimerEnable := Motor_Run;\nTONR(Good_Tmr);\nIF Good_Tmr.DN THEN\n  Attempts := 0;\nEND_IF;\n\nIF Fault AND NOT Fault_Prev AND NOT Lockout THEN\n  Tripped := 1;\n  Attempts := Attempts + 1;\n  IF Attempts >= 3 THEN\n    Lockout := 1;\n  END_IF;\nEND_IF;\nFault_Prev := Fault;\n\nRestart_Tmr.PRE := 5000;\nRestart_Tmr.TimerEnable := Tripped AND NOT Fault AND NOT Lockout;\nTONR(Restart_Tmr);\nIF Restart_Tmr.DN THEN\n  Tripped := 0;\nEND_IF;\n\nIF Reset_PB AND NOT Fault THEN\n  Lockout := 0;\n  Tripped := 0;\n  Attempts := 0;\nEND_IF;\n\nMotor_Run := Run_Cmd AND NOT Fault AND NOT Tripped AND NOT Lockout;\nRestart_Wait := Tripped AND NOT Lockout;\n`,
  tests: [
    { name: 'One trip, auto restart, good run', dt: 250, steps: [[4, { Run_Cmd: true }], [4, { Fault: true }], [10, { Fault: false }], [15, {}], [50, {}]] },
    { name: 'Held fault counts once, third trip locks out, reset', hidden: true, dt: 250, steps: [[4, { Run_Cmd: true }], [5, { Fault: true }], [25, { Fault: false }], [5, { Fault: true }], [25, { Fault: false }], [5, { Fault: true }], [30, { Fault: false }], [4, { Fault: true }], [4, { Reset_PB: true }], [4, { Fault: false }], [4, { Reset_PB: false }], [10, {}]] },
    { name: 'Good run clears the count, fault during the delay', hidden: true, dt: 250, steps: [[4, { Run_Cmd: true }], [4, { Fault: true }], [25, { Fault: false }], [50, {}], [4, { Fault: true }], [10, { Fault: false }], [4, { Fault: true }], [10, { Fault: false }], [15, {}], [6, { Run_Cmd: false }], [4, { Run_Cmd: true }]] }]
},
// ---------------- 2026-12-11 ----------------
{
  id: 'case-packer-count', title: 'Case packer and pallet counts', diff: 'Medium', topics: ['Counters', 'Edge detection', 'Production tracking'],
  desc: `<p>Parts drop off a conveyor into a shipping case. When the case has enough parts it is closed and goes onto a pallet. When the pallet is full the infeed stops until a forklift driver takes the pallet and presses <code>Pallet_Clear_PB</code>. Do this every scan, in this order:</p>
<ol>
<li><b>Pallet clear:</b> while <code>Pallet_Clear_PB</code> is on, set <code>Case_Count</code> to 0 and clear <code>Pallet_Full</code>. It does not touch <code>Parts_In_Case</code> or <code>Total_Cases</code>.</li>
<li><b>Count parts:</b> on each rising edge of <code>Part_Eye</code>, add 1 to <code>Parts_In_Case</code>. Always count, even when the pallet is full: a part already on its way still lands in the case.</li>
<li><b>Close the case:</b> <code>Case_Done</code> is TRUE for one scan when <code>Parts_In_Case</code> has <b>reached or passed</b> <code>Parts_Per_Case</code>, <code>Parts_Per_Case</code> is above 0, and the pallet is not full. On that scan set <code>Parts_In_Case</code> to 0 and add 1 to <code>Case_Count</code> and <code>Total_Cases</code>. If <code>Case_Count</code> has then reached <code>Cases_Per_Pallet</code>, set <code>Pallet_Full</code>.</li>
<li><b>Infeed:</b> <code>Infeed_Run</code> = <code>Run_Cmd</code> AND NOT <code>Pallet_Full</code>.</li>
</ol>
<p class="note">The recipe can change mid-case. If an operator drops <code>Parts_Per_Case</code> from 12 to 6 with 8 parts already in, that case is closed straight away. A case waiting on a full pallet closes on the scan the pallet is cleared.</p>`,
  tags: [
    { name: 'Part_Eye', type: 'BOOL', dir: 'in', d: 'Photo-eye, TRUE while a part passes' },
    { name: 'Parts_Per_Case', type: 'DINT', dir: 'in', d: 'Recipe: parts in a full case' },
    { name: 'Cases_Per_Pallet', type: 'DINT', dir: 'in', d: 'Recipe: cases on a full pallet' },
    { name: 'Run_Cmd', type: 'BOOL', dir: 'in', d: 'Line running' },
    { name: 'Pallet_Clear_PB', type: 'BOOL', dir: 'in', d: 'Full pallet taken away' },
    { name: 'Parts_In_Case', type: 'DINT', dir: 'out', d: 'Parts in the case being filled' },
    { name: 'Case_Done', type: 'BOOL', dir: 'out', d: 'Close the case (one scan)' },
    { name: 'Case_Count', type: 'DINT', dir: 'out', d: 'Cases on this pallet' },
    { name: 'Total_Cases', type: 'DINT', dir: 'out', d: 'Cases since power-up, never reset' },
    { name: 'Pallet_Full', type: 'BOOL', dir: 'out', d: 'Pallet full, infeed stopped' },
    { name: 'Infeed_Run', type: 'BOOL', dir: 'out', d: 'Run the infeed conveyor' },
    { name: 'Eye_Prev', type: 'BOOL', dir: 'int', d: 'Part_Eye last scan' }],
  starter: `IF Pallet_Clear_PB THEN\n  // clear the pallet\nEND_IF;\n\nIF Part_Eye AND NOT Eye_Prev THEN\n  // count the part\nEND_IF;\nEye_Prev := Part_Eye;\n\n// close the case, then the infeed\n`,
  hints: ['Case_Done must be written every scan, not just when a case closes. Set it FALSE first, then TRUE inside the IF, so it lasts exactly one scan.', 'Compare with Parts_In_Case &gt;= Parts_Per_Case, not =. If the recipe drops below the count already in the case, = never comes true again. And guard Parts_Per_Case &gt; 0, or a zero recipe closes an empty case every scan.'],
  solution: `IF Pallet_Clear_PB THEN\n  Case_Count := 0;\n  Pallet_Full := 0;\nEND_IF;\n\nIF Part_Eye AND NOT Eye_Prev THEN\n  Parts_In_Case := Parts_In_Case + 1;\nEND_IF;\nEye_Prev := Part_Eye;\n\nCase_Done := 0;\nIF (Parts_In_Case >= Parts_Per_Case) AND (Parts_Per_Case > 0) AND NOT Pallet_Full THEN\n  Case_Done := 1;\n  Parts_In_Case := 0;\n  Case_Count := Case_Count + 1;\n  Total_Cases := Total_Cases + 1;\n  IF Case_Count >= Cases_Per_Pallet THEN\n    Pallet_Full := 1;\n  END_IF;\nEND_IF;\n\nInfeed_Run := Run_Cmd AND NOT Pallet_Full;\n`,
  tests: (() => {
    const part = (n) => Array.from({ length: n }, () => [[1, { Part_Eye: true }], [1, { Part_Eye: false }]]).flat();
    return [
      { name: 'Two cases fill a pallet, then clear', steps: [[1, { Parts_Per_Case: 4, Cases_Per_Pallet: 2, Run_Cmd: true }], ...part(4), ...part(3), [1, { Part_Eye: true }], [2, { Part_Eye: false }], [1, { Pallet_Clear_PB: true }], [1, { Pallet_Clear_PB: false }]] },
      { name: 'Held eye, recipe drops mid-case, zero recipe', hidden: true, steps: [[1, { Parts_Per_Case: 4, Cases_Per_Pallet: 10, Run_Cmd: true }], [5, { Part_Eye: true }], [1, { Part_Eye: false }], ...part(2), [1, { Parts_Per_Case: 2 }], [1, {}], [1, { Parts_Per_Case: 0 }], ...part(3), [1, {}], [1, { Parts_Per_Case: 2 }], [1, {}]] },
      { name: 'Parts keep landing while the pallet is full', hidden: true, steps: [[1, { Parts_Per_Case: 2, Cases_Per_Pallet: 1, Run_Cmd: true }], ...part(2), [1, {}], ...part(3), [2, {}], [1, { Pallet_Clear_PB: true }], [1, { Pallet_Clear_PB: false }], [1, { Pallet_Clear_PB: true }], [1, { Pallet_Clear_PB: false, Run_Cmd: false }], [1, { Run_Cmd: true }]] }];
  })()
},
{
  id: 'fill-preact-learn', title: 'Bulk fill with self-learning preact', diff: 'Hard', topics: ['Sequencing', 'CASE', 'Process', 'Timers', 'REAL math'],
  desc: `<p>A bulk bag filler runs a fast gate and a slow (dribble) gate over a scale. Material is still falling when the gate shuts, so the slow gate must close a little <b>before</b> the target. That amount is the <code>Preact</code>, and the filler learns it from every fill. Use <code>Step</code> as the state, and do this every scan, in this order:</p>
<ol>
<li><b>Start:</b> on a rising edge of <code>Start_PB</code> while <code>Step</code> = 0, clear <code>Fill_Done</code> and go to step 10. A press during a fill is ignored.</li>
<li><b>Settle timer:</b> <code>Settle_Tmr</code> (TONR, 2 s) times while <code>Step</code> = 30.</li>
<li><b>Sequence:</b>
<ul>
<li>10, fast feed: when <code>Weight</code> ≥ <code>Target</code> − <code>Slow_Band</code>, go to 20.</li>
<li>20, slow feed: when <code>Weight</code> ≥ <code>Target</code> − <code>Preact</code>, go to 30.</li>
<li>30, settle: when <code>Settle_Tmr</code> is done, learn and finish: <code>Last_Error</code> := <code>Weight</code> − <code>Target</code>, then <code>Preact</code> := <code>Preact</code> + 0.5 × <code>Last_Error</code>, clamped to 0.0 … <code>Max_Preact</code>. Add 1 to <code>Fill_Count</code>, set <code>Fill_Done</code> and go to 0.</li>
</ul>
Move at most one step per scan.</li>
<li><b>Abort:</b> while <code>Abort_PB</code> is on, go to 0. An aborted fill learns nothing and does not count.</li>
<li><b>Gates:</b> <code>Fast_Gate</code> is on in step 10. <code>Slow_Gate</code> is on in steps 10 and 20.</li>
</ol>
<p class="note"><code>Preact</code> starts at 0.0 and keeps its value between fills. Falling material hits the scale hard, so the settled weight can read <i>lower</i> than the weight at cutoff: that is why the learned value needs a bottom clamp as well as a top one.</p>`,
  tags: [
    { name: 'Start_PB', type: 'BOOL', dir: 'in', d: 'Start a fill' },
    { name: 'Abort_PB', type: 'BOOL', dir: 'in', d: 'Abort the fill' },
    { name: 'Weight', type: 'REAL', dir: 'in', d: 'Scale weight, kg' },
    { name: 'Target', type: 'REAL', dir: 'in', d: 'Fill target, kg' },
    { name: 'Slow_Band', type: 'REAL', dir: 'in', d: 'Switch to slow feed this far below target, kg' },
    { name: 'Max_Preact', type: 'REAL', dir: 'in', d: 'Largest preact allowed, kg' },
    { name: 'Step', type: 'DINT', dir: 'out', d: '0 idle, 10 fast, 20 slow, 30 settle' },
    { name: 'Fast_Gate', type: 'BOOL', dir: 'out', d: 'Fast feed gate' },
    { name: 'Slow_Gate', type: 'BOOL', dir: 'out', d: 'Slow feed gate' },
    { name: 'Preact', type: 'REAL', dir: 'out', d: 'Learned in-flight amount, kg' },
    { name: 'Last_Error', type: 'REAL', dir: 'out', d: 'Settled weight minus target, last fill' },
    { name: 'Fill_Count', type: 'DINT', dir: 'out', d: 'Completed fills' },
    { name: 'Fill_Done', type: 'BOOL', dir: 'out', d: 'Last fill finished' },
    { name: 'Start_Prev', type: 'BOOL', dir: 'int', d: 'Start_PB last scan' },
    { name: 'Settle_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, 2 s' }],
  starter: `IF Start_PB AND NOT Start_Prev AND Step = 0 THEN\n  Fill_Done := 0;\n  Step := 10;\nEND_IF;\nStart_Prev := Start_PB;\n\nSettle_Tmr.PRE := 2000;\n// settle timer\n\nCASE Step OF\n  10: // fast feed\n  20: // slow feed\n  30: // settle, learn, finish\nEND_CASE;\n\n// abort, gates\n`,
  hints: ['Call TONR before the CASE with TimerEnable := (Step = 30). It resets on its own whenever the fill is not settling, and the learning runs only on the one scan the CASE leaves step 30.', 'Clamp Preact after the update with two IFs (Logix ST has no LIMIT). Overshoot (positive error) raises it, a reading below target lowers it, and it must never go below 0.0 or above Max_Preact.'],
  solution: `IF Start_PB AND NOT Start_Prev AND Step = 0 THEN\n  Fill_Done := 0;\n  Step := 10;\nEND_IF;\nStart_Prev := Start_PB;\n\nSettle_Tmr.PRE := 2000;\nSettle_Tmr.TimerEnable := (Step = 30);\nTONR(Settle_Tmr);\n\nCASE Step OF\n  10:\n    IF Weight >= Target - Slow_Band THEN\n      Step := 20;\n    END_IF;\n  20:\n    IF Weight >= Target - Preact THEN\n      Step := 30;\n    END_IF;\n  30:\n    IF Settle_Tmr.DN THEN\n      Last_Error := Weight - Target;\n      Preact := Preact + 0.5 * Last_Error;\n      IF Preact > Max_Preact THEN\n        Preact := Max_Preact;\n      END_IF;\n      IF Preact < 0.0 THEN\n        Preact := 0.0;\n      END_IF;\n      Fill_Count := Fill_Count + 1;\n      Fill_Done := 1;\n      Step := 0;\n    END_IF;\nEND_CASE;\n\nIF Abort_PB THEN\n  Step := 0;\nEND_IF;\n\nFast_Gate := (Step = 10);\nSlow_Gate := (Step = 10) OR (Step = 20);\n`,
  tests: [
    { name: 'Three fills, the preact learns', dt: 250, steps: [[1, { Target: 100.0, Slow_Band: 10.0, Max_Preact: 4.0, Weight: 0.0 }], [2, { Start_PB: true }], [2, { Start_PB: false, Weight: 60.0 }], [2, { Weight: 92.0 }], [3, { Weight: 100.0 }], [3, { Weight: 102.0 }], [8, {}],
      [2, { Weight: 0.0 }], [2, { Start_PB: true }], [2, { Start_PB: false, Weight: 95.0 }], [2, { Weight: 99.0 }], [3, { Weight: 101.0 }], [8, {}],
      [2, { Weight: 0.0 }], [2, { Start_PB: true }], [2, { Start_PB: false, Weight: 98.0 }], [2, { Weight: 98.5 }], [12, { Weight: 100.25 }]] },
    { name: 'Clamp at the top and at zero', hidden: true, dt: 250, steps: [[1, { Target: 100.0, Slow_Band: 10.0, Max_Preact: 4.0, Weight: 0.0 }], [2, { Start_PB: true }], [2, { Start_PB: false, Weight: 50.0 }], [2, { Weight: 100.0 }], [12, { Weight: 112.0 }],
      [2, { Weight: 0.0 }], [2, { Start_PB: true }], [2, { Start_PB: false, Weight: 96.0 }], [12, { Weight: 95.0 }],
      [2, { Weight: 0.0 }], [2, { Start_PB: true }], [2, { Start_PB: false, Weight: 98.5 }], [12, { Weight: 94.0 }]] },
    { name: 'Held start, press mid-fill, abort learns nothing', hidden: true, dt: 250, steps: [[1, { Target: 100.0, Slow_Band: 10.0, Max_Preact: 4.0, Weight: 0.0 }], [2, { Start_PB: true }], [2, { Weight: 95.0 }], [2, { Weight: 100.0 }], [12, { Weight: 102.0 }], [4, {}], [2, { Start_PB: false, Weight: 0.0 }],
      [2, { Start_PB: true }], [2, { Start_PB: false, Weight: 95.0 }], [2, { Start_PB: true }], [2, { Start_PB: false, Weight: 97.0 }], [3, { Abort_PB: true }], [3, { Abort_PB: false, Weight: 105.0 }],
      [2, { Weight: 0.0 }], [2, { Start_PB: true }], [2, { Start_PB: false, Weight: 99.0 }], [12, { Weight: 101.0 }]] }]
}
,{
  id: 'modbus-dint-words', title: 'Modbus 32-bit value from two registers (word order)', diff: 'Medium', topics: ['Comms', 'Bit manipulation', 'Data handling'],
  desc: `<p>A flow meter on Modbus TCP reports its totalizer as a 32-bit signed number split over two 16-bit holding registers, which arrive in the PLC as two <code>INT</code>s, <code>Reg_A</code> (first register) and <code>Reg_B</code> (second). You also write a 32-bit batch setpoint back to the meter the same way.</p>
<ul><li><code>Word_Swap</code> = 0: the high word comes first (<code>Reg_A</code> is high, <code>Reg_B</code> is low). <code>Word_Swap</code> = 1: the low word comes first.</li>
<li><code>Value</code> = high word × 65536 + low word, where the <b>low word is unsigned</b> (0–65535) and the high word carries the sign. An <code>INT</code> holding 16#86A0 reads as −31072, but as a low word it means 34464.</li>
<li>Split <code>Write_SP</code> into <code>Out_A</code> and <code>Out_B</code> using the same word order, so that reading them back gives <code>Write_SP</code>. That has to work for negative setpoints too: −1 is 16#FFFF_FFFF, so both registers are −1.</li></ul>
<p class="note">Assigning a DINT to an INT keeps the low 16 bits. Use <code>Hi</code> and <code>Lo</code> as working DINTs.</p>`,
  tags: [
    { name: 'Reg_A', type: 'INT', dir: 'in', d: 'First register read' },
    { name: 'Reg_B', type: 'INT', dir: 'in', d: 'Second register read' },
    { name: 'Word_Swap', type: 'BOOL', dir: 'in', d: '1 = low word first' },
    { name: 'Write_SP', type: 'DINT', dir: 'in', d: 'Setpoint to send' },
    { name: 'Value', type: 'DINT', dir: 'out', d: 'Combined 32-bit value' },
    { name: 'Out_A', type: 'INT', dir: 'out', d: 'First register to write' },
    { name: 'Out_B', type: 'INT', dir: 'out', d: 'Second register to write' },
    { name: 'Hi', type: 'DINT', dir: 'int', d: 'Working high word' },
    { name: 'Lo', type: 'DINT', dir: 'int', d: 'Working low word' }],
  starter: `// pick the high and low words\nIF Word_Swap THEN\n  Hi := Reg_B;\n  Lo := Reg_A;\nELSE\n  Hi := Reg_A;\n  Lo := Reg_B;\nEND_IF;\n\n// combine, then split Write_SP\n`,
  hints: ['Mask the low word with AND 16#FFFF before you add it. Lo := Reg_B sign-extends, so a register of 16#86A0 becomes −31072, and adding that takes 65536 off the total.', 'To split, take Lo := Write_SP AND 16#FFFF, then Hi := (Write_SP − Lo) / 65536. Plain Write_SP / 65536 rounds toward zero, so −100000 gives −1 instead of −2.'],
  solution: `// pick the high and low words\nIF Word_Swap THEN\n  Hi := Reg_B;\n  Lo := Reg_A;\nELSE\n  Hi := Reg_A;\n  Lo := Reg_B;\nEND_IF;\n\n// low word is unsigned: strip the sign extension\nValue := Hi * 65536 + (Lo AND 16#FFFF);\n\n// split the setpoint: exact division, no rounding\nLo := Write_SP AND 16#FFFF;\nHi := (Write_SP - Lo) / 65536;\n\nIF Word_Swap THEN\n  Out_A := Lo;\n  Out_B := Hi;\nELSE\n  Out_A := Hi;\n  Out_B := Lo;\nEND_IF;\n`,
  tests: [
    { name: 'Both word orders', steps: [[1, { Reg_A: 1, Reg_B: -31072, Write_SP: 70000 }], [1, { Word_Swap: true, Reg_A: -31072, Reg_B: 1 }]] },
    { name: 'Small values', steps: [[1, { Reg_A: 0, Reg_B: 1234, Write_SP: 500 }], [1, { Word_Swap: true, Reg_A: 1234, Reg_B: 0 }]] },
    { name: 'Negative values', hidden: true, steps: [[1, { Reg_A: -1, Reg_B: -1, Write_SP: -1 }], [1, { Reg_A: -2, Reg_B: 31072, Write_SP: -100000 }], [1, { Word_Swap: true, Reg_A: 31072, Reg_B: -2, Write_SP: -70000 }]] },
    { name: 'Low word above 32767 and the extremes', hidden: true, steps: [[1, { Reg_A: 0, Reg_B: -1, Write_SP: 65535 }], [1, { Reg_B: -32768, Write_SP: 2147483647 }], [1, { Reg_A: -32768, Reg_B: 0, Write_SP: -2147483648 }], [1, { Word_Swap: true, Reg_A: -1, Reg_B: 32767, Write_SP: 32768 }]] }]
},
{
  id: 'time-proportioning-ssr', title: 'Time-proportioning heater output (SSR)', diff: 'Hard', topics: ['Timers', 'Process control', 'Furnace'],
  desc: `<p>An electric furnace zone is switched by a solid-state relay. The PID loop gives <code>Output_Pct</code> (0–100 %), and you turn it into on/off pulses over a fixed <b>2 s</b> cycle: 25 % means on for 500 ms, then off for the rest of the cycle.</p>
<ul><li>Time the cycle with <code>Cycle_Tmr</code> (TONR, 2000 ms) that restarts itself after each cycle while <code>Enable</code> is on.</li>
<li><code>On_Time_ms</code> := <code>TRN(Output_Pct * 20.0)</code>, worked out <b>only when a new cycle starts</b> (whenever <code>Cycle_Tmr.ACC</code> = 0, which includes while disabled). A change mid-cycle waits for the next cycle, so a pulse is never cut short or stretched.</li>
<li>Minimum pulse: an on-time under 200 ms becomes 0, and one over 1800 ms becomes 2000 (always on). 200 and 1800 themselves are kept. Out-of-range outputs fall into these rules.</li>
<li><code>SSR_Out</code> is on while <code>Enable</code> and either <code>Cycle_Tmr.ACC</code> &lt; <code>On_Time_ms</code> or <code>On_Time_ms</code> &gt;= 2000, so 100 % has no off-blip when the cycle rolls over.</li>
<li>Dropping <code>Enable</code> turns the SSR off at once and restarts the cycle from zero.</li></ul><p class="note">Scan time is 100 ms.</p>`,
  tags: [
    { name: 'Enable', type: 'BOOL', dir: 'in', d: 'Zone heating enabled' },
    { name: 'Output_Pct', type: 'REAL', dir: 'in', d: 'PID output, %' },
    { name: 'SSR_Out', type: 'BOOL', dir: 'out', d: 'Solid-state relay' },
    { name: 'On_Time_ms', type: 'DINT', dir: 'out', d: 'On time this cycle' },
    { name: 'Cycle_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, 2 s cycle' }],
  starter: `Cycle_Tmr.PRE := 2000;\nCycle_Tmr.TimerEnable := Enable AND NOT Cycle_Tmr.DN;\nTONR(Cycle_Tmr);\n\n// on-time at the start of each cycle\n`,
  hints: ['Enable the TONR with Enable AND NOT Cycle_Tmr.DN. On the scan after it finishes, the enable drops for one scan, ACC goes back to 0 and the next cycle starts. Put the on-time calculation inside IF Cycle_Tmr.ACC = 0 so it only changes then.', 'Apply the 200 / 1800 ms limits with IF/ELSIF after TRN. For the output, OR in On_Time_ms &gt;= 2000, because on the scan the timer is done ACC = 2000 and ACC &lt; On_Time_ms is false.'],
  solution: `Cycle_Tmr.PRE := 2000;\nCycle_Tmr.TimerEnable := Enable AND NOT Cycle_Tmr.DN;\nTONR(Cycle_Tmr);\n\n// new cycle (or idle): take a fresh on-time\nIF Cycle_Tmr.ACC = 0 THEN\n  On_Time_ms := TRN(Output_Pct * 20.0);\n  IF On_Time_ms < 200 THEN\n    On_Time_ms := 0;\n  ELSIF On_Time_ms > 1800 THEN\n    On_Time_ms := 2000;\n  END_IF;\nEND_IF;\n\nSSR_Out := Enable AND (On_Time_ms >= 2000 OR Cycle_Tmr.ACC < On_Time_ms);\n`,
  tests: [
    { name: 'Half power', dt: 100, steps: [[1, { Enable: true, Output_Pct: 50.0 }], [4, {}], [10, {}], [10, {}], [12, {}]] },
    { name: 'A change waits for the next cycle', dt: 100, steps: [[3, { Enable: true, Output_Pct: 25.0 }], [7, { Output_Pct: 75.0 }], [16, {}], [6, {}]] },
    { name: 'Minimum pulse and always on', hidden: true, dt: 100, steps: [[1, { Enable: true, Output_Pct: 5.0 }], [5, {}], [1, { Enable: false, Output_Pct: 95.0 }], [1, { Enable: true }], [20, {}], [3, {}], [1, { Enable: false, Output_Pct: 10.0 }], [1, { Output_Pct: 90.0 }], [1, { Output_Pct: 150.0 }], [1, { Output_Pct: -20.0 }], [1, { Output_Pct: 37.5 }]] },
    { name: 'Enable drop restarts the cycle', hidden: true, dt: 100, steps: [[3, { Enable: true, Output_Pct: 50.0 }], [1, { Enable: false }], [3, { Enable: true }], [5, {}], [6, {}]] }]
}
,
// ---------------- 2026-12-13 ----------------
{
  id: 'hpu-oil-temp', title: 'Hydraulic unit oil temperature (heater / cooler)', diff: 'Easy', topics: ['Hysteresis', 'Interlocks', 'Alarms'],
  desc: `<p>A hydraulic power unit (HPU) on a furnace door and lift system keeps its oil between 30 and 50 °C. <code>Oil_Temp</code> is the reservoir temperature in °C. Every band below has a separate on and off point, so nothing chatters when the temperature sits near one of them.</p>
<ul>
<li><code>Heater_On</code> turns on at <b>25.0 °C or less</b> and off at <b>30.0 °C or more</b>. In between it stays as it was.</li>
<li><code>Cooler_On</code> (the oil cooler fan) turns on at <b>50.0 °C or more</b> and off at <b>45.0 °C or less</b>. In between it stays as it was.</li>
<li><code>Over_Temp_Trip</code> latches at <b>65.0 °C or more</b>. <code>Reset_PB</code> clears it only when the oil is <b>below 55.0 °C</b>. A reset while hotter is refused.</li>
<li><code>Pump_Run</code> follows <code>Run_Cmd</code>, is stopped by the trip, and has a <b>cold-start permissive</b>: the pump may only <i>start</i> when <code>Oil_Temp</code> is 15.0 °C or more. Once running, it keeps running if the oil cools below 15 °C. After it stops, the permissive applies again.</li>
</ul>
<p class="note">All outputs start off. A pump that the trip stopped restarts after the reset if <code>Run_Cmd</code> is still on and the permissive is met.</p>`,
  tags: [
    { name: 'Oil_Temp', type: 'REAL', dir: 'in', d: 'Reservoir temperature, °C' },
    { name: 'Run_Cmd', type: 'BOOL', dir: 'in', d: 'Run request from the sequence' },
    { name: 'Reset_PB', type: 'BOOL', dir: 'in', d: 'Trip reset' },
    { name: 'Heater_On', type: 'BOOL', dir: 'out', d: 'Immersion heater contactor' },
    { name: 'Cooler_On', type: 'BOOL', dir: 'out', d: 'Oil cooler fan' },
    { name: 'Over_Temp_Trip', type: 'BOOL', dir: 'out', d: 'Latched high-temperature trip' },
    { name: 'Pump_Run', type: 'BOOL', dir: 'out', d: 'HPU pump motor' }],
  starter: `// heater: on at 25 or less, off at 30 or more\nIF Oil_Temp <= 25.0 THEN\n  Heater_On := 1;\nEND_IF;\n\n// cooler, trip, pump\n`,
  hints: ['Use IF / ELSIF with no ELSE for each band: one branch sets the bit, the other clears it, and between the two points nothing writes it, so it keeps its last value.', 'The cold-start permissive is a seal-in: Pump_Run := Run_Cmd AND NOT Over_Temp_Trip AND (Pump_Run OR Oil_Temp &gt;= 15.0). Pump_Run on the right side is last scan\'s value.'],
  solution: `// heater band
IF Oil_Temp <= 25.0 THEN
  Heater_On := 1;
ELSIF Oil_Temp >= 30.0 THEN
  Heater_On := 0;
END_IF;

// cooler band
IF Oil_Temp >= 50.0 THEN
  Cooler_On := 1;
ELSIF Oil_Temp <= 45.0 THEN
  Cooler_On := 0;
END_IF;

// latched over-temperature trip
IF Oil_Temp >= 65.0 THEN
  Over_Temp_Trip := 1;
ELSIF Reset_PB AND Oil_Temp < 55.0 THEN
  Over_Temp_Trip := 0;
END_IF;

// pump: start permissive only, sealed in once running
Pump_Run := Run_Cmd AND NOT Over_Temp_Trip AND (Pump_Run OR Oil_Temp >= 15.0);
`,
  tests: [
    { name: 'Warm-up and cool-down', steps: [[1, { Oil_Temp: 20.0, Run_Cmd: true }], [1, { Oil_Temp: 27.0 }], [1, { Oil_Temp: 30.0 }], [1, { Oil_Temp: 40.0 }], [1, { Oil_Temp: 52.0 }], [1, { Oil_Temp: 47.0 }], [1, { Oil_Temp: 45.0 }]] },
    { name: 'Cold-start permissive', steps: [[1, { Oil_Temp: 10.0, Run_Cmd: true }], [1, { Oil_Temp: 16.0 }], [1, { Oil_Temp: 12.0 }], [1, { Run_Cmd: false }], [1, { Run_Cmd: true }], [1, { Oil_Temp: 15.0 }]] },
    { name: 'Bands entered from the other side', hidden: true, steps: [[1, { Oil_Temp: 35.0 }], [1, { Oil_Temp: 27.0 }], [1, { Oil_Temp: 25.0 }], [1, { Oil_Temp: 29.5 }], [1, { Oil_Temp: 31.0 }], [1, { Oil_Temp: 48.0 }], [1, { Oil_Temp: 50.0 }], [1, { Oil_Temp: 45.5 }], [1, { Oil_Temp: 44.0 }]] },
    { name: 'Over-temp trip and reset', hidden: true, steps: [[1, { Oil_Temp: 40.0, Run_Cmd: true }], [1, { Oil_Temp: 66.0 }], [1, { Reset_PB: true }], [1, { Oil_Temp: 60.0 }], [1, { Reset_PB: false, Oil_Temp: 54.0 }], [1, {}], [1, { Reset_PB: true }], [1, { Reset_PB: false, Oil_Temp: 44.0 }]] }]
},
{
  id: 'barcode-frame-parse', title: 'Barcode scanner frame parse (ASCII to DINT)', diff: 'Hard', topics: ['Comms', 'Arrays', 'Data handling'],
  desc: `<p>A fixed-mount barcode scanner reads the part tag on each furnace basket and sends the result over a serial / Ethernet module into <code>Rx_Data</code>, an array of 16 <code>SINT</code>s holding ASCII bytes. <code>Rx_Len</code> is the number of bytes received in this message; anything past it is <b>left over from older messages</b> and must be ignored.</p>
<p>A good frame is <b>STX</b> (2) at <code>Rx_Data[0]</code>, then ASCII digits <code>'0'</code>–<code>'9'</code> (48–57), then <b>ETX</b> (3). Bytes after the first ETX (a CR/LF, say) are ignored. The last digit before ETX is a <b>check digit</b>: the sum of the other digits MOD 10. <code>Part_Num</code> is the number made by the digits <i>without</i> the check digit. Example: STX <code>1 2 3 4 5 5</code> ETX is part 12345 (1+2+3+4+5 = 15, check digit 5).</p>
<p>Parse once on the <b>rising edge</b> of <code>Rx_Done</code>. Check in this order and report the first failure in <code>Err_Code</code>:</p>
<ol>
<li><code>Rx_Len</code> below 3 or above 16.</li>
<li><code>Rx_Data[0]</code> is not STX.</li>
<li>No ETX in <code>Rx_Data[1]</code> to <code>Rx_Data[Rx_Len − 1]</code>.</li>
<li>The number of bytes between STX and ETX is under 2 or over 10 (1–9 part digits plus the check digit, so the part number always fits in a DINT).</li>
<li>One of those bytes is not an ASCII digit.</li>
<li>The check digit is wrong.</li></ol>
<ul><li>Good read: <code>Part_Num</code> = the number, <code>Read_OK</code> = 1, <code>Err_Code</code> = 0, and <code>Read_Count</code> goes up by 1 (good reads only).</li>
<li>Bad read: <code>Part_Num</code> = 0, <code>Read_OK</code> = 0, <code>Err_Code</code> = the code above.</li>
<li>Between triggers every output holds. Holding <code>Rx_Done</code> on does not parse again, even if the buffer changes.</li></ul>`,
  tags: [
    { name: 'Rx_Data', type: 'SINT', dim: 16, dir: 'in', d: 'ARRAY[0..15] OF SINT, ASCII bytes' },
    { name: 'Rx_Len', type: 'DINT', dir: 'in', d: 'Bytes received' },
    { name: 'Rx_Done', type: 'BOOL', dir: 'in', d: 'Message received' },
    { name: 'Part_Num', type: 'DINT', dir: 'out', d: 'Decoded part number' },
    { name: 'Read_OK', type: 'BOOL', dir: 'out', d: 'Last read was good' },
    { name: 'Err_Code', type: 'DINT', dir: 'out', d: '0 good, 1–6 failure' },
    { name: 'Read_Count', type: 'DINT', dir: 'out', d: 'Good reads' },
    { name: 'Done_Prev', type: 'BOOL', dir: 'int', d: 'Rx_Done last scan' },
    { name: 'i', type: 'DINT', dir: 'int', d: 'Loop index' },
    { name: 'Etx_Pos', type: 'DINT', dir: 'int', d: 'Index of the first ETX, 0 = none' },
    { name: 'Digits', type: 'DINT', dir: 'int', d: 'Bytes between STX and ETX' },
    { name: 'Val', type: 'DINT', dir: 'int', d: 'Number being built' },
    { name: 'Sum', type: 'DINT', dir: 'int', d: 'Sum of the part digits' },
    { name: 'Err', type: 'DINT', dir: 'int', d: 'Working error code' }],
  starter: `IF Rx_Done AND NOT Done_Prev THEN\n  Err := 0;\n  Etx_Pos := 0;\n  IF Rx_Len < 3 OR Rx_Len > 16 THEN\n    Err := 1;\n  ELSIF Rx_Data[0] <> 2 THEN\n    Err := 2;\n  ELSE\n    // find the first ETX, then check and convert the digits\n  END_IF;\n\n  // write the outputs\nEND_IF;\nDone_Prev := Rx_Done;\n`,
  hints: ['Search FOR i := 1 TO Rx_Len − 1 and EXIT at the first byte equal to 3. Stopping at Rx_Len − 1 is what keeps stale bytes from an older, longer message out of the parse. Then Digits := Etx_Pos − 1.', 'A digit test is Rx_Data[i] &gt;= 48 AND Rx_Data[i] &lt;= 57, so \'/\' (47) and \':\' (58) fail. Build the number with Val := Val * 10 + (Rx_Data[i] − 48) for i up to Etx_Pos − 2, and compare Sum MOD 10 with Rx_Data[Etx_Pos − 1] − 48.'],
  solution: `IF Rx_Done AND NOT Done_Prev THEN
  Err := 0;
  Etx_Pos := 0;
  Val := 0;
  Sum := 0;
  IF Rx_Len < 3 OR Rx_Len > 16 THEN
    Err := 1;
  ELSIF Rx_Data[0] <> 2 THEN
    Err := 2;
  ELSE
    // first ETX inside this message only
    FOR i := 1 TO Rx_Len - 1 DO
      IF Rx_Data[i] = 3 THEN
        Etx_Pos := i;
        EXIT;
      END_IF;
    END_FOR;
    IF Etx_Pos = 0 THEN
      Err := 3;
    ELSE
      Digits := Etx_Pos - 1;
      IF Digits < 2 OR Digits > 10 THEN
        Err := 4;
      ELSE
        FOR i := 1 TO Etx_Pos - 1 DO
          IF Rx_Data[i] < 48 OR Rx_Data[i] > 57 THEN
            Err := 5;
            EXIT;
          END_IF;
        END_FOR;
        IF Err = 0 THEN
          // part digits, then the check digit
          FOR i := 1 TO Etx_Pos - 2 DO
            Val := Val * 10 + (Rx_Data[i] - 48);
            Sum := Sum + (Rx_Data[i] - 48);
          END_FOR;
          IF Sum MOD 10 <> Rx_Data[Etx_Pos - 1] - 48 THEN
            Err := 6;
          END_IF;
        END_IF;
      END_IF;
    END_IF;
  END_IF;

  IF Err = 0 THEN
    Part_Num := Val;
    Read_OK := 1;
    Read_Count := Read_Count + 1;
  ELSE
    Part_Num := 0;
    Read_OK := 0;
  END_IF;
  Err_Code := Err;
END_IF;
Done_Prev := Rx_Done;
`,
  tests: [
    { name: 'Good reads', steps: [[1, { Rx_Data: bc('\x02123455\x03\r\n'), Rx_Len: 10, Rx_Done: true }], [1, { Rx_Done: false }], [1, { Rx_Data: bc('\x020077\x03'), Rx_Len: 6, Rx_Done: true }], [1, { Rx_Done: false }]] },
    { name: 'Wrong check digit', steps: [[1, { Rx_Data: bc('\x02123456\x03'), Rx_Len: 8, Rx_Done: true }], [1, { Rx_Done: false }]] },
    { name: 'Digit edges and bad characters', hidden: true, steps: [[1, { Rx_Data: bc('\x029098\x03'), Rx_Len: 6, Rx_Done: true }], [1, { Rx_Done: false }], [1, { Rx_Data: bc('\x021:23\x03'), Rx_Len: 6, Rx_Done: true }], [1, { Rx_Done: false }], [1, { Rx_Data: bc('\x0212/3\x03'), Rx_Len: 6, Rx_Done: true }], [1, { Rx_Done: false }], [1, { Rx_Data: bc('\x021234567895\x03'), Rx_Len: 12, Rx_Done: true }], [1, { Rx_Done: false }], [1, { Rx_Data: bc('\x0212345678901\x03'), Rx_Len: 13, Rx_Done: true }], [1, { Rx_Done: false }], [1, { Rx_Data: bc('\x025\x03'), Rx_Len: 3, Rx_Done: true }], [1, { Rx_Done: false }]] },
    { name: 'Stale bytes, lengths, held trigger', hidden: true, steps: [[1, { Rx_Data: bc('\x0212340\x03'), Rx_Len: 7, Rx_Done: true }], [1, { Rx_Done: false }], [1, { Rx_Len: 6, Rx_Done: true }], [1, { Rx_Done: false }], [1, { Rx_Len: 20, Rx_Done: true }], [1, { Rx_Done: false }], [1, { Rx_Len: 2, Rx_Done: true }], [1, { Rx_Done: false }], [1, { Rx_Data: bc('X12340\x03'), Rx_Len: 7, Rx_Done: true }], [1, { Rx_Done: false }], [1, { Rx_Data: bc('\x0212340\x03'), Rx_Len: 7, Rx_Done: true }], [2, { Rx_Data: bc('\x02999\x03'), Rx_Len: 5 }], [1, { Rx_Done: false }], [1, { Rx_Done: true }]] }]
},
// ---------------- 2026-12-14 ----------------
{
  id: 'merge-alternate', title: 'Two-lane merge with alternating priority', diff: 'Medium', topics: ['Interlocks', 'Conveyors', 'Arbitration'],
  desc: `<p>Two infeed conveyors, lane A and lane B, feed one merge conveyor. Each lane has a photo-eye at its discharge end that is on while a product is waiting there (<code>A_Ready</code>, <code>B_Ready</code>). <code>Merge_Clear</code> is on when the merge belt has room for another product. Only one lane may release at a time.</p>
<ul>
<li>While <code>Run_Cmd</code> is on, the merge is clear and <b>no release is active</b>, grant a lane that has a product waiting by turning on <code>A_Release</code> or <code>B_Release</code>. Never turn both on.</li>
<li>If only one lane is ready, it goes. If <b>both</b> are ready, give it to the lane that did <i>not</i> get the last grant, so neither lane starves. <code>Last_Was_A</code> remembers which lane was granted last; after power-up (FALSE) a tie goes to A.</li>
<li>A release holds until that lane's eye clears (the product has left). It does not need <code>Merge_Clear</code> to stay on, because the product it just released fills the merge.</li>
<li>When a release ends because its eye cleared, add 1 to <code>Merge_Count</code>. A new grant may be made on the same scan if the merge is still clear.</li>
<li>Dropping <code>Run_Cmd</code> cancels any release at once, without counting it.</li>
</ul>`,
  tags: [
    { name: 'Run_Cmd', type: 'BOOL', dir: 'in', d: 'Merge running' },
    { name: 'Merge_Clear', type: 'BOOL', dir: 'in', d: 'Room on the merge belt' },
    { name: 'A_Ready', type: 'BOOL', dir: 'in', d: 'Product waiting at lane A' },
    { name: 'B_Ready', type: 'BOOL', dir: 'in', d: 'Product waiting at lane B' },
    { name: 'A_Release', type: 'BOOL', dir: 'out', d: 'Run lane A discharge belt' },
    { name: 'B_Release', type: 'BOOL', dir: 'out', d: 'Run lane B discharge belt' },
    { name: 'Merge_Count', type: 'DINT', dir: 'out', d: 'Products merged' },
    { name: 'Last_Was_A', type: 'BOOL', dir: 'int', d: 'Last grant went to lane A' }],
  starter: `// 1. end a release when its eye clears\n\n// 2. cancel on Run_Cmd off\n\n// 3. grant one lane when idle and clear\nIF Run_Cmd AND Merge_Clear AND NOT A_Release AND NOT B_Release THEN\n\nEND_IF;\n`,
  hints: ['End releases first, then grant. That order lets a new grant follow on the same scan, and the grant IF can then simply require both releases to be off.', 'Lane A wins when A_Ready AND (NOT B_Ready OR NOT Last_Was_A). Put B in the ELSIF, so the two grants can never both happen in one scan.'],
  solution: `// a release ends when its product has left the eye
IF A_Release AND NOT A_Ready THEN
  A_Release := 0;
  Merge_Count := Merge_Count + 1;
END_IF;
IF B_Release AND NOT B_Ready THEN
  B_Release := 0;
  Merge_Count := Merge_Count + 1;
END_IF;

IF NOT Run_Cmd THEN
  A_Release := 0;
  B_Release := 0;
END_IF;

// grant one lane, alternating on a tie
IF Run_Cmd AND Merge_Clear AND NOT A_Release AND NOT B_Release THEN
  IF A_Ready AND (NOT B_Ready OR NOT Last_Was_A) THEN
    A_Release := 1;
    Last_Was_A := 1;
  ELSIF B_Ready THEN
    B_Release := 1;
    Last_Was_A := 0;
  END_IF;
END_IF;
`,
  tests: [
    { name: 'One lane at a time', steps: [[1, { Run_Cmd: true, Merge_Clear: true }], [1, { A_Ready: true }], [1, { Merge_Clear: false }], [1, { A_Ready: false }], [1, { B_Ready: true }], [1, { Merge_Clear: true }], [1, { Merge_Clear: false }], [1, { B_Ready: false }]] },
    { name: 'First tie goes to A', steps: [[1, { Run_Cmd: true }], [1, { A_Ready: true, B_Ready: true }], [1, { Merge_Clear: true }], [1, { Merge_Clear: false, A_Ready: false }], [1, { Merge_Clear: true }]] },
    { name: 'Ties alternate', hidden: true, steps: [[1, { Run_Cmd: true, Merge_Clear: true, A_Ready: true, B_Ready: true }], [1, { Merge_Clear: false, A_Ready: false }], [1, { Merge_Clear: true, A_Ready: true }], [1, { Merge_Clear: false, B_Ready: false }], [1, { Merge_Clear: true, B_Ready: true }], [1, { Merge_Clear: false, A_Ready: false }], [1, { Merge_Clear: true, A_Ready: true }], [1, { Merge_Clear: false, B_Ready: false }], [1, { B_Ready: true }]] },
    { name: 'Run drop and back-to-back grants', hidden: true, steps: [[1, { Merge_Clear: true, A_Ready: true, B_Ready: true }], [1, { Run_Cmd: true }], [1, { Run_Cmd: false }], [1, { Run_Cmd: true }], [1, { B_Ready: false }], [1, { A_Ready: false }], [1, { B_Ready: true }], [1, { Run_Cmd: false }], [1, { Run_Cmd: true, Merge_Clear: false }]] }]
},
{
  id: 'axis-homing', title: 'Axis homing sequence (seek, back off, creep)', diff: 'Hard', topics: ['CASE', 'Motion', 'Sequencing', 'Timers'],
  desc: `<p>A furnace charge car is driven by a VFD and tracked by an incremental encoder (<code>Enc_Count</code>). After power-up its counts mean nothing until it is <b>homed</b> against the home limit switch <code>Home_LS</code>. Write the homing sequence as a <code>CASE</code> on <code>Step</code>:</p>
<ol>
<li><b>Idle (0).</b> A <b>rising edge</b> of <code>Home_PB</code> starts homing: go to 10 and clear <code>Homed</code> and <code>Home_Fault</code>. A held button must not start it again after it finishes, and pressing it while homing does nothing.</li>
<li><b>Seek (10).</b> Drive reverse at fast speed until <code>Home_LS</code> is on, then go to 20. If the car is already on the switch, this happens on the first scan.</li>
<li><b>Back off (20).</b> Drive forward at slow speed until <code>Home_LS</code> goes off, then go to 30.</li>
<li><b>Creep (30).</b> Drive reverse at slow speed until <code>Home_LS</code> comes on again. On that scan save <code>Home_Offset := Enc_Count</code>, set <code>Homed</code> and go back to 0. Homing on the slow approach is what makes it repeatable.</li>
</ol>
<ul>
<li>Outputs: <code>Move_Rev</code> in 10 and 30, <code>Move_Fwd</code> in 20, <code>Slow_Speed</code> in 20 and 30. All off in 0.</li>
<li>The whole sequence must finish within <b>10 s</b> (use the <code>Home_Tmr</code> TONR). If it doesn't, latch <code>Home_Fault</code> and go to 0.</li>
<li><code>Stop_PB</code> aborts to 0 at any time. The car is left not homed, with no fault.</li>
<li><code>Position</code> = <code>Enc_Count − Home_Offset</code> while <code>Homed</code>, otherwise 0.</li>
</ul>
<p class="note">Scan time is 100 ms.</p>`,
  tags: [
    { name: 'Home_PB', type: 'BOOL', dir: 'in', d: 'Start homing' },
    { name: 'Stop_PB', type: 'BOOL', dir: 'in', d: 'Abort' },
    { name: 'Home_LS', type: 'BOOL', dir: 'in', d: 'Home limit switch' },
    { name: 'Enc_Count', type: 'DINT', dir: 'in', d: 'Raw encoder counts' },
    { name: 'Move_Fwd', type: 'BOOL', dir: 'out', d: 'VFD run forward' },
    { name: 'Move_Rev', type: 'BOOL', dir: 'out', d: 'VFD run reverse' },
    { name: 'Slow_Speed', type: 'BOOL', dir: 'out', d: 'VFD preset: creep speed' },
    { name: 'Homed', type: 'BOOL', dir: 'out', d: 'Position is valid' },
    { name: 'Home_Fault', type: 'BOOL', dir: 'out', d: 'Homing timed out' },
    { name: 'Home_Offset', type: 'DINT', dir: 'out', d: 'Counts at the home point' },
    { name: 'Position', type: 'DINT', dir: 'out', d: 'Counts from home' },
    { name: 'Step', type: 'DINT', dir: 'int', d: '0, 10, 20, 30' },
    { name: 'Start_Edge', type: 'BOOL', dir: 'int', d: 'One-scan start' },
    { name: 'PB_Prev', type: 'BOOL', dir: 'int', d: 'Home_PB last scan' },
    { name: 'Home_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, homing timeout' }],
  starter: `Start_Edge := Home_PB AND NOT PB_Prev;\nPB_Prev := Home_PB;\n\nCASE Step OF\n  0:\n    // idle\n  10:\n    // seek reverse, fast\nEND_CASE;\n`,
  hints: ['Run Home_Tmr with TimerEnable := Step &lt;&gt; 0. It resets by itself every time the sequence goes back to 0, so a second attempt after a fault starts with a fresh 10 s.', 'Step 20 waits for NOT Home_LS and step 30 for Home_LS. Capture Enc_Count only in step 30: the fast approach in step 10 overshoots by a different amount every time.'],
  solution: `Start_Edge := Home_PB AND NOT PB_Prev;
PB_Prev := Home_PB;

IF Start_Edge AND Step = 0 THEN
  Step := 10;
  Homed := 0;
  Home_Fault := 0;
END_IF;

IF Stop_PB THEN
  Step := 0;
END_IF;

// 10 s for the whole sequence
Home_Tmr.PRE := 10000;
Home_Tmr.TimerEnable := Step <> 0;
TONR(Home_Tmr);
IF Home_Tmr.DN THEN
  Step := 0;
  Home_Fault := 1;
END_IF;

CASE Step OF
  10: // seek reverse, fast
    IF Home_LS THEN Step := 20; END_IF;
  20: // back off forward, slow
    IF NOT Home_LS THEN Step := 30; END_IF;
  30: // creep reverse, slow, home on the edge
    IF Home_LS THEN
      Home_Offset := Enc_Count;
      Homed := 1;
      Step := 0;
    END_IF;
END_CASE;

Move_Rev := (Step = 10) OR (Step = 30);
Move_Fwd := Step = 20;
Slow_Speed := (Step = 20) OR (Step = 30);

IF Homed THEN
  Position := Enc_Count - Home_Offset;
ELSE
  Position := 0;
END_IF;
`,
  tests: [
    { name: 'Normal homing', dt: 100, steps: [[3, { Enc_Count: 5000 }], [1, { Home_PB: true }], [5, { Home_PB: false, Enc_Count: 3000 }], [5, { Home_LS: true, Enc_Count: 1200 }], [5, { Home_LS: false, Enc_Count: 1350 }], [5, { Home_LS: true, Enc_Count: 1310 }], [4, { Enc_Count: 1810 }]] },
    { name: 'Already on the switch', hidden: true, dt: 100, steps: [[1, { Home_LS: true, Enc_Count: 100 }], [1, { Home_PB: true }], [4, { Home_PB: false }], [4, { Home_LS: false, Enc_Count: 180 }], [4, { Home_LS: true, Enc_Count: 150 }], [4, { Enc_Count: -350 }]] },
    { name: 'Held button, then re-home', hidden: true, dt: 100, steps: [[1, { Home_PB: true, Enc_Count: 2000 }], [4, { Home_LS: true, Enc_Count: 400 }], [4, { Home_LS: false, Enc_Count: 450 }], [4, { Home_LS: true, Enc_Count: 420 }], [4, { Enc_Count: 520 }], [1, { Home_PB: false }], [1, { Home_PB: true }], [4, {}]] },
    { name: 'Timeout, retry, stop', hidden: true, dt: 100, steps: [[1, { Home_PB: true, Enc_Count: 900 }], [50, { Home_PB: false }], [55, {}], [1, { Home_PB: true }], [4, { Home_PB: false }], [1, { Stop_PB: true }], [4, { Stop_PB: false }]] }]
},
{
  id: 'agitator-interval', title: 'Quench tank agitator run / rest cycle', diff: 'Easy', topics: ['Timers', 'Sequencing', 'Counters'],
  desc: `<p>The agitator in a quench tank doesn't run all the time. While enabled it runs for <code>Run_Time</code> ms, rests for <code>Rest_Time</code> ms, and repeats. Use the two TONR timers <code>Run_Tmr</code> and <code>Rest_Tmr</code>, and the bit <code>Resting</code> to remember which phase you are in.</p>
<ul>
<li>The cycle runs while <code>Enable</code> is on and <code>Motor_Fault</code> is off. It always starts with the <b>run</b> phase.</li>
<li><code>Agitator_Run</code> is on during the run phase only. <code>Resting</code> is on during the rest phase only.</li>
<li>Each time a run phase finishes, add 1 to <code>Cycle_Count</code> (once per run, not once per scan).</li>
<li>If <code>Enable</code> drops or <code>Motor_Fault</code> comes on, stop at once: <code>Agitator_Run</code> and <code>Resting</code> off, both timers reset. When the cycle starts again it begins with a <b>full</b> run phase. <code>Cycle_Count</code> keeps its value.</li>
</ul>
<p class="note">Scan time is 100 ms.</p>`,
  tags: [
    { name: 'Enable', type: 'BOOL', dir: 'in', d: 'Agitation wanted' },
    { name: 'Motor_Fault', type: 'BOOL', dir: 'in', d: 'Overload / drive fault' },
    { name: 'Run_Time', type: 'DINT', dir: 'in', d: 'Run phase, ms' },
    { name: 'Rest_Time', type: 'DINT', dir: 'in', d: 'Rest phase, ms' },
    { name: 'Agitator_Run', type: 'BOOL', dir: 'out', d: 'Motor starter' },
    { name: 'Resting', type: 'BOOL', dir: 'out', d: 'In the rest phase' },
    { name: 'Cycle_Count', type: 'DINT', dir: 'out', d: 'Completed run phases' },
    { name: 'Run_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, run phase' },
    { name: 'Rest_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, rest phase' }],
  starter: `Run_Tmr.PRE := Run_Time;\nRun_Tmr.TimerEnable := Enable AND NOT Motor_Fault AND NOT Resting;\nTONR(Run_Tmr);\n`,
  hints: ['Each timer is enabled only in its own phase, so it resets by itself the scan after the phase ends. When Run_Tmr.DN comes on, set Resting; when Rest_Tmr.DN comes on, clear it.', 'Clear Resting whenever Enable is off or Motor_Fault is on. Otherwise a stop during the rest phase leaves Resting set, and the next start begins with a rest instead of a run.'],
  solution: `// a stop always returns to the start of the run phase
IF NOT Enable OR Motor_Fault THEN
  Resting := 0;
END_IF;

Run_Tmr.PRE := Run_Time;
Run_Tmr.TimerEnable := Enable AND NOT Motor_Fault AND NOT Resting;
TONR(Run_Tmr);
IF Run_Tmr.DN THEN
  Resting := 1;
  Cycle_Count := Cycle_Count + 1;
END_IF;

Rest_Tmr.PRE := Rest_Time;
Rest_Tmr.TimerEnable := Enable AND NOT Motor_Fault AND Resting;
TONR(Rest_Tmr);
IF Rest_Tmr.DN THEN
  Resting := 0;
END_IF;

Agitator_Run := Enable AND NOT Motor_Fault AND NOT Resting;
`,
  tests: [
    { name: 'Two full cycles', dt: 100, steps: [[2, { Run_Time: 2000, Rest_Time: 1000 }], [10, { Enable: true }], [16, {}], [9, {}], [11, {}], [11, {}], [10, {}]] },
    { name: 'Stop during rest, restart', hidden: true, dt: 100, steps: [[26, { Run_Time: 2000, Rest_Time: 1500, Enable: true }], [5, { Enable: false }], [10, { Enable: true }], [15, {}], [6, {}]] },
    { name: 'Fault mid-run, then full run', hidden: true, dt: 100, steps: [[15, { Run_Time: 2000, Rest_Time: 1000, Enable: true }], [5, { Motor_Fault: true }], [15, { Motor_Fault: false }], [10, {}], [3, {}]] }]
},
{
  id: 'scale-settle', title: 'Weigh scale settle detection and capture', diff: 'Hard', topics: ['Arrays', 'MOD', 'Filtering', 'Edge detection'],
  desc: `<p>A bin on a load cell is weighed after filling, but the reading bounces for a while after the gate closes. Decide when the weight has <b>settled</b> and capture it once.</p>
<ul>
<li>While <code>Enable</code> is on, store <code>Weight</code> every scan in <code>Buf[0..4]</code>, used as a ring buffer of the <b>last 5 samples</b> (including this scan's).</li>
<li><code>Stable</code> is on when the buffer holds 5 samples taken since <code>Enable</code> came on <b>and</b> the spread of those 5 (largest − smallest) is <code>&lt;= Tolerance</code>.</li>
<li>On the scan <code>Stable</code> turns on, set <code>Settled_Wt</code> to the average of the 5 samples and add 1 to <code>Weigh_Count</code>. Both hold until the next time <code>Stable</code> turns on.</li>
<li>When <code>Enable</code> is off: <code>Stable</code> is off and the buffer counts as empty, so after <code>Enable</code> comes back it needs 5 new samples before it can be stable again. <code>Settled_Wt</code> and <code>Weigh_Count</code> keep their values.</li>
</ul>`,
  tags: [
    { name: 'Enable', type: 'BOOL', dir: 'in', d: 'Weighing active' },
    { name: 'Weight', type: 'REAL', dir: 'in', d: 'Load cell, kg' },
    { name: 'Tolerance', type: 'REAL', dir: 'in', d: 'Max spread for stable, kg' },
    { name: 'Stable', type: 'BOOL', dir: 'out', d: 'Weight has settled' },
    { name: 'Settled_Wt', type: 'REAL', dir: 'out', d: 'Captured weight, kg' },
    { name: 'Weigh_Count', type: 'DINT', dir: 'out', d: 'Captures made' },
    { name: 'Buf', type: 'REAL', dim: 5, dir: 'int', d: 'ARRAY[0..4] OF REAL' },
    { name: 'Idx', type: 'DINT', dir: 'int', d: 'Next slot to write' },
    { name: 'Count', type: 'DINT', dir: 'int', d: 'Samples since enable (max 5)' },
    { name: 'Was_Stable', type: 'BOOL', dir: 'int', d: 'Stable last scan' },
    { name: 'Lo', type: 'REAL', dir: 'int', d: 'Scratch' },
    { name: 'Hi', type: 'REAL', dir: 'int', d: 'Scratch' },
    { name: 'Sum', type: 'REAL', dir: 'int', d: 'Scratch' },
    { name: 'i', type: 'DINT', dir: 'int', d: 'Loop index' }],
  starter: `IF Enable THEN\n  Buf[Idx] := Weight;\n  Idx := (Idx + 1) MOD 5;\n  // count samples, find the spread\nELSE\n  // empty the buffer\nEND_IF;\n`,
  hints: ['Keep a Count of samples since Enable came on, capped at 5, and only test the spread when Count = 5. The array starts full of zeros, so an empty scale would look perfectly stable on the first scan otherwise.', 'The spread has to look at all 5 samples: start Lo and Hi at Buf[0] and loop. Comparing only the newest and oldest samples misses a bounce in the middle. Save Stable into Was_Stable before working it out, so you can catch the rising edge.'],
  solution: `Was_Stable := Stable;
Stable := 0;

IF NOT Enable THEN
  Count := 0;
  Idx := 0;
ELSE
  Buf[Idx] := Weight;
  Idx := (Idx + 1) MOD 5;
  IF Count < 5 THEN
    Count := Count + 1;
  END_IF;

  IF Count = 5 THEN
    Lo := Buf[0];
    Hi := Buf[0];
    Sum := 0.0;
    FOR i := 0 TO 4 DO
      IF Buf[i] < Lo THEN Lo := Buf[i]; END_IF;
      IF Buf[i] > Hi THEN Hi := Buf[i]; END_IF;
      Sum := Sum + Buf[i];
    END_FOR;
    Stable := (Hi - Lo) <= Tolerance;
  END_IF;
END_IF;

// capture once, on the rising edge
IF Stable AND NOT Was_Stable THEN
  Settled_Wt := Sum / 5.0;
  Weigh_Count := Weigh_Count + 1;
END_IF;
`,
  tests: [
    { name: 'Bounce, then settle', steps: [[1, { Tolerance: 0.5 }], [1, { Enable: true, Weight: 96.0 }], [1, { Weight: 104.0 }], [1, { Weight: 99.0 }], [1, { Weight: 100.5 }], [1, { Weight: 100.0 }], [1, { Weight: 100.25 }], [1, { Weight: 100.0 }], [1, { Weight: 100.25 }], [1, { Weight: 100.0 }], [3, {}]] },
    { name: 'Empty scale needs 5 samples', hidden: true, steps: [[1, { Tolerance: 0.5, Enable: true, Weight: 0.0 }], [1, {}], [1, {}], [1, {}], [1, {}], [3, {}], [1, { Enable: false }], [1, { Enable: true, Weight: 0.25 }], [3, {}], [1, {}]] },
    { name: 'Bounce in the middle', hidden: true, steps: [[1, { Tolerance: 1.0, Enable: true, Weight: 50.0 }], [4, {}], [1, { Weight: 53.0 }], [1, { Weight: 50.0 }], [1, { Weight: 50.5 }], [1, { Weight: 50.0 }], [1, {}], [1, {}], [1, { Weight: 60.0 }], [1, { Weight: 75.0 }], [5, { Weight: 75.5 }], [2, {}]] }]
},
// ---------------- 2026-12-16 ----------------
{
  id: 'fan-airflow-proof', title: 'Combustion air fan airflow proof', diff: 'Medium', topics: ['Interlocks', 'Timers', 'Fault codes'],
  desc: `<p>A furnace combustion air fan has a differential pressure switch, <code>Air_Flow_PS</code>, that proves air is really moving. The burner may only light once airflow is proven, so prove it properly and trip the fan when proof fails.</p>
<ul>
<li><code>Fan_Run</code> = <code>Fan_Start</code> AND NOT <code>Proof_Fault</code>.</li>
<li><code>Air_Proven</code> is on once the fan is running and <code>Air_Flow_PS</code> has been made for <b>1 s without a break</b>. It drops the moment the switch opens or the fan stops. A switch that flutters never proves.</li>
<li>While the fan is running and airflow is <b>not</b> proven, time it. If airflow is still not proven after <b>5 s</b>, latch <code>Proof_Fault</code> (which stops the fan). The 5 s starts again from zero each time <code>Air_Proven</code> drops.</li>
<li><code>Fault_Code</code> says why: <b>1</b> = failed to prove (airflow was never proven since this start), <b>2</b> = lost proof (it was proven, then dropped out for 5 s).</li>
<li><code>Reset_PB</code> clears <code>Proof_Fault</code> and sets <code>Fault_Code</code> to 0, but only while <code>Fan_Start</code> is off, so a reset can never restart the fan by itself.</li>
</ul>
<p class="note">Scan time is 100 ms.</p>`,
  tags: [
    { name: 'Fan_Start', type: 'BOOL', dir: 'in', d: 'Run request from the burner sequence' },
    { name: 'Air_Flow_PS', type: 'BOOL', dir: 'in', d: 'Airflow pressure switch, made = flow' },
    { name: 'Reset_PB', type: 'BOOL', dir: 'in', d: 'Operator reset' },
    { name: 'Fan_Run', type: 'BOOL', dir: 'out', d: 'Fan starter' },
    { name: 'Air_Proven', type: 'BOOL', dir: 'out', d: 'Burner permissive' },
    { name: 'Proof_Fault', type: 'BOOL', dir: 'out', d: 'Latched trip' },
    { name: 'Fault_Code', type: 'DINT', dir: 'out', d: '0 none, 1 failed to prove, 2 lost proof' },
    { name: 'Was_Proven', type: 'BOOL', dir: 'int', d: 'Proven at least once since this start' },
    { name: 'On_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, 1 s switch on-delay' },
    { name: 'Prove_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, 5 s proof timeout' }],
  starter: `Fan_Run := Fan_Start AND NOT Proof_Fault;\n\nOn_Tmr.PRE := 1000;\nOn_Tmr.TimerEnable := Fan_Run AND Air_Flow_PS;\nTONR(On_Tmr);\n`,
  hints: ['Enable Prove_Tmr with Fan_Run AND NOT Air_Proven, not with NOT Air_Flow_PS. Then a fluttering switch keeps the timeout running instead of resetting it every time it blips closed.', 'Keep a Was_Proven bit: set it whenever Air_Proven is on, clear it whenever the fan is not running. When the timeout is done, Was_Proven picks code 2 over code 1.'],
  solution: `IF Reset_PB AND NOT Fan_Start THEN
  Proof_Fault := 0;
  Fault_Code := 0;
END_IF;

Fan_Run := Fan_Start AND NOT Proof_Fault;
IF NOT Fan_Run THEN
  Was_Proven := 0;
END_IF;

// switch must be made for 1 s without a break
On_Tmr.PRE := 1000;
On_Tmr.TimerEnable := Fan_Run AND Air_Flow_PS;
TONR(On_Tmr);
Air_Proven := On_Tmr.DN;
IF Air_Proven THEN
  Was_Proven := 1;
END_IF;

// proof timeout runs whenever the fan runs unproven
Prove_Tmr.PRE := 5000;
Prove_Tmr.TimerEnable := Fan_Run AND NOT Air_Proven;
TONR(Prove_Tmr);
IF Prove_Tmr.DN THEN
  Proof_Fault := 1;
  IF Was_Proven THEN
    Fault_Code := 2;
  ELSE
    Fault_Code := 1;
  END_IF;
END_IF;

Fan_Run := Fan_Start AND NOT Proof_Fault;
Air_Proven := Air_Proven AND Fan_Run;
`,
  tests: [
    { name: 'Proves, loses airflow, reset', dt: 100, steps: [[3, {}], [5, { Fan_Start: true }], [20, { Air_Flow_PS: true }], [20, { Air_Flow_PS: false }], [40, {}], [5, { Reset_PB: true }], [5, { Reset_PB: false, Fan_Start: false }], [5, { Reset_PB: true }], [5, { Reset_PB: false }]] },
    { name: 'Fluttering switch never proves', hidden: true, dt: 100, steps: [[1, { Fan_Start: true }], [6, { Air_Flow_PS: true }], [6, { Air_Flow_PS: false }], [6, { Air_Flow_PS: true }], [6, { Air_Flow_PS: false }], [6, { Air_Flow_PS: true }], [6, { Air_Flow_PS: false }], [6, { Air_Flow_PS: true }], [20, { Air_Flow_PS: false }], [5, { Air_Flow_PS: true }], [5, { Reset_PB: true }], [5, { Reset_PB: false, Fan_Start: false }], [5, { Reset_PB: true }], [5, { Reset_PB: false, Fan_Start: true }], [20, {}]] },
    { name: 'Brief dropout, stop and restart', hidden: true, dt: 100, steps: [[20, { Fan_Start: true, Air_Flow_PS: true }], [20, { Air_Flow_PS: false }], [20, { Air_Flow_PS: true }], [10, { Fan_Start: false }], [5, { Fan_Start: true, Air_Flow_PS: false }], [30, {}], [30, {}]] }]
},
{
  id: 'leak-decay-test', title: 'Pressure decay leak test', diff: 'Hard', topics: ['Sequencing', 'CASE', 'Timers', 'Analog'],
  desc: `<p>A test station checks valve bodies for leaks: pressurize the part with air, let it settle, then see how much pressure it loses in a fixed time. Build the sequence with <code>CASE Step OF</code>.</p>
<table class="tt"><tr><th>Step</th><th>What happens</th></tr>
<tr><td>0 Idle</td><td>Valves closed. A <b>rising edge</b> of <code>Start_PB</code> clears <code>Pass</code>, <code>Fail</code>, <code>Fail_Code</code> and <code>Decay</code>, then goes to 10. Holding Start does not start another test.</td></tr>
<tr><td>10 Fill</td><td><code>Fill_Valve</code> on. Go to 20 once <code>Pressure &gt;= Test_PSI</code>. If it has not got there <b>5 s</b> after entering step 10, it is a gross leak: <code>Fail</code>, <code>Fail_Code</code> = 1, go to 40.</td></tr>
<tr><td>20 Settle</td><td>Both valves closed for <b>2 s</b> while the air temperature settles. At the end, store the pressure in <code>P_Start</code> and go to 30.</td></tr>
<tr><td>30 Test</td><td>Both valves closed for <b>3 s</b>. At the end, <code>Decay := P_Start − Pressure</code>. If <code>Decay &lt;= Max_Decay</code> set <code>Pass</code>, otherwise <code>Fail</code> with <code>Fail_Code</code> = 2. Go to 40.</td></tr>
<tr><td>40 Vent</td><td><code>Vent_Valve</code> on until <code>Pressure &lt; 1.0</code>, then back to 0.</td></tr>
</table>
<ul>
<li><code>Abort_PB</code> during step 10, 20 or 30: <code>Fail</code>, <code>Fail_Code</code> = 3, go to 40. It does nothing in 0 or 40.</li>
<li>Each step's time counts from when that step was entered. The results hold in idle until the next start.</li>
</ul>
<p class="note">Scan time is 100 ms. Use the one timer <code>Step_Tmr</code> for all three timed steps.</p>`,
  tags: [
    { name: 'Start_PB', type: 'BOOL', dir: 'in', d: 'Cycle start' },
    { name: 'Abort_PB', type: 'BOOL', dir: 'in', d: 'Abort test' },
    { name: 'Pressure', type: 'REAL', dir: 'in', d: 'Part pressure, psi' },
    { name: 'Test_PSI', type: 'REAL', dir: 'in', d: 'Fill target, psi' },
    { name: 'Max_Decay', type: 'REAL', dir: 'in', d: 'Allowed loss over the test, psi' },
    { name: 'Step', type: 'DINT', dir: 'out', d: '0, 10, 20, 30, 40' },
    { name: 'Fill_Valve', type: 'BOOL', dir: 'out', d: 'Supply solenoid' },
    { name: 'Vent_Valve', type: 'BOOL', dir: 'out', d: 'Exhaust solenoid' },
    { name: 'Pass', type: 'BOOL', dir: 'out', d: 'Good part' },
    { name: 'Fail', type: 'BOOL', dir: 'out', d: 'Reject' },
    { name: 'Fail_Code', type: 'DINT', dir: 'out', d: '1 no fill, 2 decay, 3 abort' },
    { name: 'Decay', type: 'REAL', dir: 'out', d: 'Measured loss, psi' },
    { name: 'P_Start', type: 'REAL', dir: 'int', d: 'Pressure at end of settle' },
    { name: 'Start_Edge', type: 'BOOL', dir: 'int', d: 'One-scan start pulse' },
    { name: 'Start_Prev', type: 'BOOL', dir: 'int', d: 'Edge memory' },
    { name: 'Last_Step', type: 'DINT', dir: 'int', d: 'Step on the previous scan' },
    { name: 'Step_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, step timer' }],
  starter: `CASE Step OF\n  0: // idle\n    ;\n  10: // fill\n    ;\nEND_CASE;\n\nFill_Valve := Step = 10;\nVent_Valve := Step = 40;\n`,
  hints: ['One timer for every step: set its PRE from Step, and enable it with (Step = Last_Step) AND (Step = 10 OR Step = 20 OR Step = 30). Save Last_Step after the TONR call, so the enable is FALSE for one scan after each step change and the timer resets.', 'Capture P_Start at the end of the settle, not when the fill finishes. The pressure always drops a little while the air cools, and that drop is not a leak.'],
  solution: `Start_Edge := Start_PB AND NOT Start_Prev;
Start_Prev := Start_PB;

// one step timer, reset on every step change
IF Step = 10 THEN
  Step_Tmr.PRE := 5000;
ELSIF Step = 20 THEN
  Step_Tmr.PRE := 2000;
ELSE
  Step_Tmr.PRE := 3000;
END_IF;
Step_Tmr.TimerEnable := (Step = Last_Step) AND (Step = 10 OR Step = 20 OR Step = 30);
TONR(Step_Tmr);
Last_Step := Step;

CASE Step OF
  0: // idle
    IF Start_Edge THEN
      Pass := 0;
      Fail := 0;
      Fail_Code := 0;
      Decay := 0.0;
      Step := 10;
    END_IF;
  10: // fill
    IF Pressure >= Test_PSI THEN
      Step := 20;
    ELSIF Step_Tmr.DN THEN
      Fail := 1;
      Fail_Code := 1;
      Step := 40;
    END_IF;
  20: // settle
    IF Step_Tmr.DN THEN
      P_Start := Pressure;
      Step := 30;
    END_IF;
  30: // measure
    IF Step_Tmr.DN THEN
      Decay := P_Start - Pressure;
      IF Decay <= Max_Decay THEN
        Pass := 1;
      ELSE
        Fail := 1;
        Fail_Code := 2;
      END_IF;
      Step := 40;
    END_IF;
  40: // vent
    IF Pressure < 1.0 THEN
      Step := 0;
    END_IF;
END_CASE;

IF Abort_PB AND (Step = 10 OR Step = 20 OR Step = 30) THEN
  Fail := 1;
  Fail_Code := 3;
  Step := 40;
END_IF;

Fill_Valve := Step = 10;
Vent_Valve := Step = 40;
`,
  tests: [
    { name: 'Good part passes', dt: 100, steps: [[2, { Test_PSI: 50.0, Max_Decay: 1.0, Pressure: 0.0 }], [1, { Start_PB: true }], [10, { Start_PB: false }], [10, { Pressure: 50.5 }], [20, { Pressure: 50.0 }], [10, { Pressure: 49.5 }], [20, {}], [5, { Pressure: 0.0 }]] },
    { name: 'Leaky part fails', dt: 100, steps: [[2, { Test_PSI: 50.0, Max_Decay: 1.0, Pressure: 0.0 }], [1, { Start_PB: true }], [10, { Start_PB: false }], [10, { Pressure: 51.0 }], [20, { Pressure: 50.0 }], [10, { Pressure: 49.0 }], [20, { Pressure: 47.5 }], [5, { Pressure: 0.5 }]] },
    { name: 'Settling drop is not a leak, held Start', hidden: true, dt: 100, steps: [[2, { Test_PSI: 50.0, Max_Decay: 1.0, Pressure: 0.0 }], [1, { Start_PB: true }], [10, {}], [5, { Pressure: 52.0 }], [10, { Pressure: 49.0 }], [12, {}], [15, { Pressure: 48.75 }], [20, {}], [10, { Pressure: 0.0 }], [1, { Start_PB: false }], [1, { Start_PB: true }], [5, {}]] },
    { name: 'No fill, vent, then abort in settle', hidden: true, dt: 100, steps: [[2, { Test_PSI: 60.0, Max_Decay: 0.5, Pressure: 0.0 }], [1, { Start_PB: true }], [20, { Start_PB: false, Pressure: 20.0 }], [20, {}], [20, {}], [5, { Pressure: 0.0 }], [1, { Start_PB: true }], [5, { Start_PB: false, Pressure: 60.0 }], [5, { Abort_PB: true }], [5, { Abort_PB: false }], [5, { Pressure: 0.25 }], [5, { Abort_PB: true }]] }]
},
// ---------------- 2026-12-17 ----------------
{
  id: 'tool-life-counter', title: 'Press die life counter with warning', diff: 'Easy', topics: ['Counters', 'Production tracking', 'Edge detection'],
  desc: `<p>A stamping press wears out its die after a set number of strokes. Track the die's life so maintenance can change it before it starts making scrap. Do this every scan, in this order:</p>
<ol>
<li><b>Die change:</b> while <code>Die_Change_PB</code> is on, set <code>Stroke_Count</code> to 0.</li>
<li><b>Count:</b> on each <b>rising edge</b> of <code>Press_Cycle</code>, add 1 to <code>Stroke_Count</code> and to <code>Total_Strokes</code>. A stroke held on for several scans counts once. <code>Total_Strokes</code> is the press's lifetime count: a die change never clears it.</li>
<li><b>Remaining:</b> <code>Remaining</code> = <code>Die_Life</code> − <code>Stroke_Count</code>, but never below 0.</li>
<li><b>Expired:</b> <code>Die_Expired</code> is TRUE when <code>Die_Life</code> &gt; 0 and <code>Stroke_Count</code> has reached <code>Die_Life</code> (at exactly <code>Die_Life</code> strokes it is expired).</li>
<li><b>Warning:</b> <code>Die_Warn</code> is TRUE when <code>Die_Life</code> &gt; 0, the die is not expired, and <code>Remaining</code> ≤ <code>Warn_Strokes</code>.</li>
<li><code>Press_Permit</code> = NOT <code>Die_Expired</code>.</li>
</ol>
<p class="note">A <code>Die_Life</code> of 0 means no limit has been entered: never warn or expire. Maintenance may change <code>Die_Life</code> at any time, even below the current count.</p>`,
  tags: [
    { name: 'Press_Cycle', type: 'BOOL', dir: 'in', d: 'On once per stroke (top-of-stroke switch)' },
    { name: 'Die_Change_PB', type: 'BOOL', dir: 'in', d: 'New die fitted' },
    { name: 'Die_Life', type: 'DINT', dir: 'in', d: 'Strokes the die is good for (0 = no limit)' },
    { name: 'Warn_Strokes', type: 'DINT', dir: 'in', d: 'Warn this many strokes before the end' },
    { name: 'Stroke_Count', type: 'DINT', dir: 'out', d: 'Strokes on this die' },
    { name: 'Total_Strokes', type: 'DINT', dir: 'out', d: 'Lifetime press strokes' },
    { name: 'Remaining', type: 'DINT', dir: 'out', d: 'Strokes left, never negative' },
    { name: 'Die_Warn', type: 'BOOL', dir: 'out', d: 'Change the die soon' },
    { name: 'Die_Expired', type: 'BOOL', dir: 'out', d: 'Die life used up' },
    { name: 'Press_Permit', type: 'BOOL', dir: 'out', d: 'Press may cycle' },
    { name: 'Cycle_Prev', type: 'BOOL', dir: 'int', d: 'Press_Cycle last scan' }],
  starter: `IF Die_Change_PB THEN\n  Stroke_Count := 0;\nEND_IF;\n\n// count strokes on the rising edge of Press_Cycle\n\n// remaining, expired, warning, permit\n`,
  hints: ['Compare Press_Cycle with Cycle_Prev for the edge, and copy Press_Cycle into Cycle_Prev every scan, outside the IF.', 'Logix ST has no MAX, so clamp Remaining with an IF after the subtraction. Put Die_Life &gt; 0 in both the expired and the warning lines.'],
  solution: `IF Die_Change_PB THEN\n  Stroke_Count := 0;\nEND_IF;\n\nIF Press_Cycle AND NOT Cycle_Prev THEN\n  Stroke_Count := Stroke_Count + 1;\n  Total_Strokes := Total_Strokes + 1;\nEND_IF;\nCycle_Prev := Press_Cycle;\n\nRemaining := Die_Life - Stroke_Count;\nIF Remaining < 0 THEN\n  Remaining := 0;\nEND_IF;\n\nDie_Expired := (Die_Life > 0) AND (Stroke_Count >= Die_Life);\nDie_Warn := (Die_Life > 0) AND NOT Die_Expired AND (Remaining <= Warn_Strokes);\nPress_Permit := NOT Die_Expired;\n`,
  tests: [
    { name: 'Wear out a die, then change it', steps: [[1, { Die_Life: 10, Warn_Strokes: 3 }], ...strokes(6), ...strokes(1), ...strokes(2), ...strokes(1), ...strokes(1), [1, { Die_Change_PB: true }], [1, { Die_Change_PB: false }], ...strokes(2)] },
    { name: 'Held stroke, no limit set, limit lowered and raised', hidden: true, steps: [[1, { Die_Life: 0, Warn_Strokes: 3 }], [10, { Press_Cycle: true }], [3, { Press_Cycle: false }], ...strokes(5), [1, { Die_Life: 5 }], [1, { Die_Life: 6 }], [1, { Die_Life: 20 }], [1, { Die_Life: 8 }], [1, { Die_Change_PB: true }], [1, { Die_Change_PB: false }]] },
    { name: 'Warning and expiry boundaries', hidden: true, steps: [[1, { Die_Life: 5, Warn_Strokes: 2 }], ...strokes(2), ...strokes(1), ...strokes(1), ...strokes(1), [1, { Warn_Strokes: 0 }], [1, { Die_Life: 6 }]] }]
},
{
  id: 'fuel-air-cross-limit', title: 'Fuel / air cross-limiting (combustion ratio)', diff: 'Medium', topics: ['Process control', 'Furnaces', 'REAL math', 'Interlocks'],
  desc: `<p>A furnace burner gets its fuel and air setpoints from one <code>Firing_Demand</code> (0–100 %). If both just followed demand, a fast load change would leave the burner fuel-rich for a moment, which makes soot and CO. <b>Cross-limiting</b> fixes that: air leads on the way up and fuel leads on the way down. Every scan:</p>
<ol>
<li>Clamp <code>Firing_Demand</code> to 0.0–100.0 and use the clamped value (call it Demand) below.</li>
<li><code>Ratio_Fault</code> is TRUE when <code>Air_Ratio</code> &lt; 0.5. Check it every scan, burner on or off.</li>
<li>If <code>Burner_On</code> is FALSE: <code>Fuel_SP</code> = 0.0, <code>Air_SP</code> = 0.0.</li>
<li>Else if <code>Ratio_Fault</code>: <code>Fuel_SP</code> = 0.0 and <code>Air_SP</code> = 100.0 (shut the fuel, purge with full air).</li>
<li>Otherwise:
<ul>
<li><code>Air_SP</code> = <code>Air_Ratio</code> × the <b>larger</b> of Demand and <code>Fuel_PV</code>, clamped to at most 100.0. Air never drops below what the fuel actually flowing needs.</li>
<li><code>Fuel_SP</code> = the <b>smaller</b> of Demand and <code>Air_PV</code> / <code>Air_Ratio</code>, and never below 0.0. Fuel never rises past what the air actually flowing can burn.</li>
</ul></li>
<li><code>Fuel_Limited</code> is TRUE when the burner is on, there is no ratio fault, and <code>Air_PV</code> / <code>Air_Ratio</code> &lt; Demand (fuel is being held back by the air).</li>
</ol>
<p class="note">All flows are in % of their range. With <code>Air_Ratio</code> = 1.25, 40 % fuel needs 50 % air.</p>`,
  tags: [
    { name: 'Burner_On', type: 'BOOL', dir: 'in', d: 'Flame proven, modulating' },
    { name: 'Firing_Demand', type: 'REAL', dir: 'in', d: 'From the temperature loop, %' },
    { name: 'Fuel_PV', type: 'REAL', dir: 'in', d: 'Measured fuel flow, %' },
    { name: 'Air_PV', type: 'REAL', dir: 'in', d: 'Measured air flow, %' },
    { name: 'Air_Ratio', type: 'REAL', dir: 'in', d: 'Air % per fuel % (about 1.1–1.4)' },
    { name: 'Fuel_SP', type: 'REAL', dir: 'out', d: 'Fuel flow setpoint, %' },
    { name: 'Air_SP', type: 'REAL', dir: 'out', d: 'Air flow setpoint, %' },
    { name: 'Fuel_Limited', type: 'BOOL', dir: 'out', d: 'Fuel held back by air' },
    { name: 'Ratio_Fault', type: 'BOOL', dir: 'out', d: 'Air_Ratio not valid' },
    { name: 'Dem', type: 'REAL', dir: 'int', d: 'Clamped demand' },
    { name: 'Air_Base', type: 'REAL', dir: 'int', d: 'Larger of demand and fuel flow' },
    { name: 'Fuel_Max', type: 'REAL', dir: 'int', d: 'Fuel the measured air can burn' }],
  starter: `Dem := Firing_Demand;\n// clamp Dem to 0..100\n\nRatio_Fault := Air_Ratio < 0.5;\n\nIF NOT Burner_On THEN\n  Fuel_SP := 0.0;\n  Air_SP := 0.0;\nELSIF Ratio_Fault THEN\n  // safe state\nELSE\n  // cross-limits\nEND_IF;\n`,
  hints: ['Logix ST has no MIN or MAX. Copy one value into Air_Base, then overwrite it with an IF if the other is larger. Do the same for the fuel side with Fuel_Max.', 'The air side looks at the measured fuel flow (Fuel_PV) and the fuel side looks at the measured air flow (Air_PV). Divide only once Ratio_Fault has ruled out a ratio of 0.'],
  solution: `Dem := Firing_Demand;\nIF Dem > 100.0 THEN\n  Dem := 100.0;\nELSIF Dem < 0.0 THEN\n  Dem := 0.0;\nEND_IF;\n\nRatio_Fault := Air_Ratio < 0.5;\nFuel_Limited := 0;\n\nIF NOT Burner_On THEN\n  Fuel_SP := 0.0;\n  Air_SP := 0.0;\nELSIF Ratio_Fault THEN\n  Fuel_SP := 0.0;\n  Air_SP := 100.0;\nELSE\n  // air leads on the way up: never less than the fuel actually flowing needs\n  Air_Base := Dem;\n  IF Fuel_PV > Air_Base THEN\n    Air_Base := Fuel_PV;\n  END_IF;\n  Air_SP := Air_Base * Air_Ratio;\n  IF Air_SP > 100.0 THEN\n    Air_SP := 100.0;\n  END_IF;\n\n  // fuel leads on the way down: never more than the air actually flowing can burn\n  Fuel_Max := Air_PV / Air_Ratio;\n  IF Fuel_Max < Dem THEN\n    Fuel_SP := Fuel_Max;\n    Fuel_Limited := 1;\n  ELSE\n    Fuel_SP := Dem;\n  END_IF;\n  IF Fuel_SP < 0.0 THEN\n    Fuel_SP := 0.0;\n  END_IF;\nEND_IF;\n`,
  tests: [
    { name: 'Load up, then load down', steps: [[1, { Burner_On: true, Air_Ratio: 1.25, Firing_Demand: 50.0, Fuel_PV: 50.0, Air_PV: 62.5 }], [1, { Firing_Demand: 70.0 }], [1, { Air_PV: 75.0 }], [1, { Air_PV: 87.5 }], [1, { Fuel_PV: 70.0 }], [1, { Firing_Demand: 40.0 }], [1, { Fuel_PV: 40.0 }], [1, { Air_PV: 50.0 }]] },
    { name: 'Clamps: demand out of range, air at 100 %, bad air reading', hidden: true, steps: [[1, { Burner_On: true, Air_Ratio: 1.25, Firing_Demand: 90.0, Fuel_PV: 90.0, Air_PV: 100.0 }], [1, { Firing_Demand: 120.0 }], [1, { Firing_Demand: -5.0, Fuel_PV: 10.0 }], [1, { Fuel_PV: 0.0 }], [1, { Firing_Demand: 30.0, Air_PV: -2.5 }]] },
    { name: 'Ratio fault and burner off', hidden: true, steps: [[1, { Burner_On: false, Air_Ratio: 1.25, Firing_Demand: 60.0, Fuel_PV: 0.0, Air_PV: 0.0 }], [1, { Burner_On: true, Air_Ratio: 0.0, Air_PV: 50.0 }], [1, { Burner_On: false }], [1, { Burner_On: true, Air_Ratio: 2.0 }], [1, { Air_PV: 100.0, Fuel_PV: 60.0 }]] }]
},
// ---------------- 2026-12-18 ----------------
{
  id: 'screw-jam-amps', title: 'Screw conveyor jam trip from motor amps (inrush blanking)', diff: 'Medium', topics: ['Interlocks', 'Timers', 'Alarms', 'REAL math'],
  desc: `<p>A screw conveyor feeding a furnace charger has no motion sensor, so a jam is detected from motor current. The catch: every start draws 5–6× full-load amps for a moment, and that inrush must not look like a jam. Every scan:</p>
<ol>
<li><code>Load_Pct</code> = <code>Motor_Amps</code> / <code>FLA</code> × 100.0. If <code>FLA</code> is 0 or less (not entered yet), <code>Load_Pct</code> = 0.0.</li>
<li><code>Reset_PB</code> clears <code>Jam_Trip</code>, but <b>only while <code>Run_Cmd</code> is off</b>. A reset with the run command still on is refused, so the screw can't restart straight into the jam.</li>
<li><code>Motor_Run</code> = <code>Run_Cmd</code> AND NOT <code>Jam_Trip</code>.</li>
<li><b>Inrush blanking:</b> <code>Inrush_Tmr</code> times for <b>2 s</b> while <code>Motor_Run</code> is on and resets when it is off. Until it is done, the amps are ignored. Every start gets a fresh 2 s.</li>
<li><b>Jam:</b> once blanking is done, if <code>Load_Pct</code> is <b>150 % or more continuously for 1.5 s</b> (<code>Jam_Tmr</code>), latch <code>Jam_Trip</code>. A spike that drops back below 150 % before 1.5 s does not trip, and the next spike times from zero.</li>
<li><code>High_Amps_Warn</code> = blanking done AND <code>Load_Pct</code> ≥ 110 %.</li>
</ol>
<p class="note">Scan time is 100 ms. With <code>FLA</code> = 20 A, 30 A is 150 %.</p>`,
  tags: [
    { name: 'Run_Cmd', type: 'BOOL', dir: 'in', d: 'Run request from the sequence' },
    { name: 'Motor_Amps', type: 'REAL', dir: 'in', d: 'Motor current from the drive / CT, A' },
    { name: 'FLA', type: 'REAL', dir: 'in', d: 'Motor full-load amps (nameplate)' },
    { name: 'Reset_PB', type: 'BOOL', dir: 'in', d: 'Jam reset' },
    { name: 'Motor_Run', type: 'BOOL', dir: 'out', d: 'Motor contactor' },
    { name: 'Jam_Trip', type: 'BOOL', dir: 'out', d: 'Latched jam trip' },
    { name: 'High_Amps_Warn', type: 'BOOL', dir: 'out', d: 'Running heavy (≥ 110 %)' },
    { name: 'Load_Pct', type: 'REAL', dir: 'out', d: 'Motor load, % of FLA' },
    { name: 'Inrush_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, 2000 ms blanking' },
    { name: 'Jam_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, 1500 ms jam delay' }],
  starter: `IF FLA > 0.0 THEN\n  Load_Pct := Motor_Amps / FLA * 100.0;\nELSE\n  Load_Pct := 0.0;\nEND_IF;\n\n// reset (only with Run_Cmd off), then Motor_Run\n\n// inrush blanking timer\n\n// jam timer and latch, warning\n`,
  hints: ['Enable Inrush_Tmr with Motor_Run. TONR resets when its enable drops, so every stop-start (including the one after a jam reset) gets a fresh blanking period for free.', 'Enable Jam_Tmr with Inrush_Tmr.DN AND (Load_Pct &gt;= 150.0). Because the enable drops the moment the amps fall back, a short spike resets it, which is exactly the "continuously" in the spec.'],
  solution: `IF FLA > 0.0 THEN\n  Load_Pct := Motor_Amps / FLA * 100.0;\nELSE\n  Load_Pct := 0.0;\nEND_IF;\n\n// a reset is only accepted with the run command off\nIF Reset_PB AND NOT Run_Cmd THEN\n  Jam_Trip := 0;\nEND_IF;\n\nMotor_Run := Run_Cmd AND NOT Jam_Trip;\n\n// ignore the starting inrush\nInrush_Tmr.PRE := 2000;\nInrush_Tmr.TimerEnable := Motor_Run;\nTONR(Inrush_Tmr);\n\n// sustained overload after blanking = jam\nJam_Tmr.PRE := 1500;\nJam_Tmr.TimerEnable := Inrush_Tmr.DN AND (Load_Pct >= 150.0);\nTONR(Jam_Tmr);\nIF Jam_Tmr.DN THEN\n  Jam_Trip := 1;\nEND_IF;\n\nHigh_Amps_Warn := Inrush_Tmr.DN AND (Load_Pct >= 110.0);\n`,
  tests: [
    { name: 'Start inrush, heavy running, jam, reset', dt: 100, steps: [[2, { FLA: 20.0, Motor_Amps: 0.0 }], [1, { Run_Cmd: true, Motor_Amps: 110.0 }], [17, {}], [10, { Motor_Amps: 18.0 }], [10, { Motor_Amps: 23.0 }], [8, { Motor_Amps: 35.0 }], [15, {}], [5, { Reset_PB: true }], [5, { Reset_PB: false, Run_Cmd: false, Motor_Amps: 0.0 }], [3, { Reset_PB: true }], [5, { Reset_PB: false }]] },
    { name: 'Short spikes do not trip, FLA not entered', hidden: true, dt: 100, steps: [[2, { FLA: 20.0, Motor_Amps: 18.0 }], [1, { Run_Cmd: true }], [30, {}], [10, { Motor_Amps: 32.0 }], [5, { Motor_Amps: 20.0 }], [10, { Motor_Amps: 40.0 }], [5, { Motor_Amps: 18.0 }], [10, { Motor_Amps: 31.0 }], [5, { FLA: 0.0, Motor_Amps: 50.0 }], [20, {}]] },
    { name: 'Every restart is blanked', hidden: true, dt: 100, steps: [[2, { FLA: 20.0, Motor_Amps: 0.0 }], [1, { Run_Cmd: true, Motor_Amps: 18.0 }], [30, {}], [5, { Run_Cmd: false, Motor_Amps: 0.0 }], [1, { Run_Cmd: true, Motor_Amps: 120.0 }], [17, {}], [10, { Motor_Amps: 19.0 }], [10, { Motor_Amps: 31.0 }], [12, {}], [5, { Run_Cmd: false, Reset_PB: true, Motor_Amps: 0.0 }], [1, { Reset_PB: false, Run_Cmd: true, Motor_Amps: 110.0 }], [12, {}]] }]
},
{
  id: 'cip-sequence', title: 'Clean-in-place (CIP) sequence with temperature hold', diff: 'Hard', topics: ['Sequencing', 'CASE', 'Timers', 'Process control', 'Alarms'],
  desc: `<p>A process skid is cleaned in place: rinse, hot caustic wash, rinse, drain. The caustic only counts once it is hot, so the wash time must be <b>4 s of continuous time at temperature</b>. Use <code>Step</code> as the state:</p>
<div class="scroll"><table class="tt"><tr><th>Step</th><th>Phase</th><th>Outputs on</th><th>Moves on when</th></tr>
<tr><td>0</td><td>Idle</td><td>none</td><td>rising edge of <code>Start_PB</code>, and <code>CIP_Fault</code> is off → 10. Clear <code>CIP_Done</code>.</td></tr>
<tr><td>10</td><td>Pre-rinse</td><td>Supply_Pump, Rinse_Valve</td><td>3 s (<code>Rinse_Tmr</code>) → 20</td></tr>
<tr><td>20</td><td>Caustic heat-up</td><td>Supply_Pump, Caustic_Valve, Heater</td><td><code>Return_Temp</code> ≥ 75.0 → 30</td></tr>
<tr><td>30</td><td>Caustic hold</td><td>Supply_Pump, Caustic_Valve, Heater only while <code>Return_Temp</code> &lt; 78.0</td><td>4 s (<code>Hold_Tmr</code>) → 40. But if <code>Return_Temp</code> drops <b>below 70.0</b>, go back to 20: the hold starts again from zero when it is hot again.</td></tr>
<tr><td>40</td><td>Final rinse</td><td>Supply_Pump, Rinse_Valve</td><td>3 s (<code>Final_Tmr</code>) → 50</td></tr>
<tr><td>50</td><td>Drain</td><td>Drain_Valve</td><td>2 s (<code>Drain_Tmr</code>) → 0 and set <code>CIP_Done</code></td></tr></table></div>
<ul>
<li><b>Flow fault:</b> in steps 10–40 the pump is running, so if <code>Flow_OK</code> is off for <b>1 s</b> continuously (<code>Flow_Tmr</code>), latch <code>CIP_Fault</code> and go to step 0. A shorter flow dip is ignored. Flow is not checked in Idle or Drain.</li>
<li><code>Reset_PB</code> clears <code>CIP_Fault</code>. A start is refused while the fault is latched.</li>
<li><code>Stop_PB</code> sends the sequence to step 0 at any time (no fault, no done).</li>
<li>Move at most one step per scan. <code>CIP_Done</code> stays on until the next start.</li>
</ul>
<p class="note">Scan time is 100 ms. A dip to 72 °C in the hold does not restart it (that is between 70 and 75), it just turns the heater on.</p>`,
  tags: [
    { name: 'Start_PB', type: 'BOOL', dir: 'in', d: 'Start CIP' },
    { name: 'Stop_PB', type: 'BOOL', dir: 'in', d: 'Abort to idle' },
    { name: 'Reset_PB', type: 'BOOL', dir: 'in', d: 'Fault reset' },
    { name: 'Flow_OK', type: 'BOOL', dir: 'in', d: 'Supply flow switch' },
    { name: 'Return_Temp', type: 'REAL', dir: 'in', d: 'CIP return temperature, °C' },
    { name: 'Step', type: 'DINT', dir: 'out', d: '0, 10, 20, 30, 40, 50' },
    { name: 'Supply_Pump', type: 'BOOL', dir: 'out', d: 'CIP supply pump' },
    { name: 'Rinse_Valve', type: 'BOOL', dir: 'out', d: 'Rinse water valve' },
    { name: 'Caustic_Valve', type: 'BOOL', dir: 'out', d: 'Caustic tank valve' },
    { name: 'Heater', type: 'BOOL', dir: 'out', d: 'CIP heat exchanger steam' },
    { name: 'Drain_Valve', type: 'BOOL', dir: 'out', d: 'Drain to sewer' },
    { name: 'CIP_Done', type: 'BOOL', dir: 'out', d: 'Last cycle completed' },
    { name: 'CIP_Fault', type: 'BOOL', dir: 'out', d: 'Latched flow fault' },
    { name: 'Start_Prev', type: 'BOOL', dir: 'int', d: 'Start_PB last scan' },
    { name: 'Rinse_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, 3000 ms' },
    { name: 'Hold_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, 4000 ms' },
    { name: 'Final_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, 3000 ms' },
    { name: 'Drain_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, 2000 ms' },
    { name: 'Flow_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, 1000 ms' }],
  starter: `IF Start_PB AND NOT Start_Prev AND Step = 0 AND NOT CIP_Fault THEN\n  CIP_Done := 0;\n  Step := 10;\nEND_IF;\nStart_Prev := Start_PB;\n\n// one TONR per timed step, enabled by Step = n\nRinse_Tmr.PRE := 3000;\nRinse_Tmr.TimerEnable := Step = 10;\nTONR(Rinse_Tmr);\n\nCASE Step OF\n  10: IF Rinse_Tmr.DN THEN Step := 20; END_IF;\n  // 20, 30, 40, 50\nEND_CASE;\n\n// flow fault, stop, outputs from Step\n`,
  hints: ['Call every TONR before the CASE with TimerEnable := (Step = n). Each timer then runs only in its own step and resets the moment the step changes, so going 30 → 20 → 30 restarts the hold by itself.', 'In step 30 test the cold condition first (Return_Temp &lt; 70.0 → 20), then Hold_Tmr.DN. Work the outputs out at the end from Step alone, so every output drops on the same scan the step changes, including after a fault or a stop.'],
  solution: `// start on the rising edge, only from idle with no fault\nIF Start_PB AND NOT Start_Prev AND Step = 0 AND NOT CIP_Fault THEN\n  CIP_Done := 0;\n  Step := 10;\nEND_IF;\nStart_Prev := Start_PB;\n\nIF Reset_PB THEN\n  CIP_Fault := 0;\nEND_IF;\n\n// step timers: each one runs only in its own step\nRinse_Tmr.PRE := 3000;\nRinse_Tmr.TimerEnable := Step = 10;\nTONR(Rinse_Tmr);\nHold_Tmr.PRE := 4000;\nHold_Tmr.TimerEnable := Step = 30;\nTONR(Hold_Tmr);\nFinal_Tmr.PRE := 3000;\nFinal_Tmr.TimerEnable := Step = 40;\nTONR(Final_Tmr);\nDrain_Tmr.PRE := 2000;\nDrain_Tmr.TimerEnable := Step = 50;\nTONR(Drain_Tmr);\n\n// no flow while the pump should be running\nFlow_Tmr.PRE := 1000;\nFlow_Tmr.TimerEnable := (Step >= 10) AND (Step <= 40) AND NOT Flow_OK;\nTONR(Flow_Tmr);\n\nCASE Step OF\n  10: IF Rinse_Tmr.DN THEN\n        Step := 20;\n      END_IF;\n  20: IF Return_Temp >= 75.0 THEN\n        Step := 30;\n      END_IF;\n  30: IF Return_Temp < 70.0 THEN\n        Step := 20;\n      ELSIF Hold_Tmr.DN THEN\n        Step := 40;\n      END_IF;\n  40: IF Final_Tmr.DN THEN\n        Step := 50;\n      END_IF;\n  50: IF Drain_Tmr.DN THEN\n        Step := 0;\n        CIP_Done := 1;\n      END_IF;\nEND_CASE;\n\nIF Flow_Tmr.DN THEN\n  CIP_Fault := 1;\n  Step := 0;\nEND_IF;\nIF Stop_PB THEN\n  Step := 0;\nEND_IF;\n\n// outputs from the step\nSupply_Pump := (Step >= 10) AND (Step <= 40);\nRinse_Valve := (Step = 10) OR (Step = 40);\nCaustic_Valve := (Step = 20) OR (Step = 30);\nHeater := (Step = 20) OR ((Step = 30) AND (Return_Temp < 78.0));\nDrain_Valve := Step = 50;\n`,
  tests: [
    { name: 'Full cleaning cycle', dt: 100, steps: [[2, { Flow_OK: true, Return_Temp: 20.0 }], [1, { Start_PB: true }], [15, { Start_PB: false }], [30, {}], [10, { Return_Temp: 76.0 }], [10, { Return_Temp: 79.0 }], [30, {}], [12, { Return_Temp: 60.0 }], [20, {}], [8, {}], [12, {}], [5, {}]] },
    { name: 'Temperature dip restarts the hold', hidden: true, dt: 100, steps: [[2, { Flow_OK: true, Return_Temp: 20.0 }], [1, { Start_PB: true }], [40, { Start_PB: false }], [10, { Return_Temp: 76.0 }], [15, {}], [10, { Return_Temp: 72.0 }], [5, { Return_Temp: 68.0 }], [10, { Return_Temp: 74.0 }], [20, { Return_Temp: 77.0 }], [15, {}], [15, {}]] },
    { name: 'Flow dip, flow fault, start refused until reset, stop', hidden: true, dt: 100, steps: [[2, { Flow_OK: true, Return_Temp: 20.0 }], [1, { Start_PB: true }], [5, { Start_PB: false }], [5, { Flow_OK: false }], [5, { Flow_OK: true }], [20, { Flow_OK: false }], [5, { Flow_OK: true }], [1, { Start_PB: true }], [5, { Start_PB: false }], [3, { Reset_PB: true }], [3, { Reset_PB: false }], [1, { Start_PB: true }], [5, {}], [5, { Stop_PB: true }], [5, { Stop_PB: false }]] },
    { name: 'Drain ignores flow, held start does not restart', hidden: true, dt: 100, steps: [[2, { Flow_OK: true, Return_Temp: 80.0 }], [1, { Start_PB: true }], [40, {}], [50, {}], [20, {}], [30, { Flow_OK: false }], [10, {}], [10, { Flow_OK: true }]] }]
},
{
  id: 'hopper-level-switches', title: 'Hopper fill from point level switches (illogical-state fault)', diff: 'Easy', topics: ['Interlocks', 'Seal-in', 'Alarms', 'Hysteresis'],
  desc: `<p>A feed hopper has three point level switches mounted low to high: <code>LS_Low</code>, <code>LS_Mid</code> and <code>LS_High</code>. Each one is TRUE when material covers it. A feeder valve <code>Fill_Valve</code> refills the hopper.</p>
<ul>
<li><b>Illogical state:</b> material can't cover a higher switch without covering the ones below it. If <code>LS_Mid</code> is covered while <code>LS_Low</code> is not, or <code>LS_High</code> is covered while <code>LS_Mid</code> is not, a switch has failed. Latch <code>Sensor_Fault</code>.</li>
<li><code>Reset_PB</code> clears <code>Sensor_Fault</code>, but only once the switches agree again. A reset while they still disagree does nothing.</li>
<li><code>Level_Code</code>: 0 = empty, 1 = low covered, 2 = mid covered, 3 = high covered (the highest covered switch). While the switches disagree right now it is <b>-1</b>.</li>
<li><code>Fill_Valve</code> opens when <code>LS_Low</code> is uncovered and stays open until <code>LS_High</code> is covered (it must not close at the low switch). It only runs in <code>Auto</code> with no <code>Sensor_Fault</code>; either one dropping closes it, and it does not reopen by itself until the level next falls below <code>LS_Low</code>.</li>
</ul>`,
  tags: [
    { name: 'LS_Low', type: 'BOOL', dir: 'in', d: 'Low switch covered' },
    { name: 'LS_Mid', type: 'BOOL', dir: 'in', d: 'Mid switch covered' },
    { name: 'LS_High', type: 'BOOL', dir: 'in', d: 'High switch covered' },
    { name: 'Auto', type: 'BOOL', dir: 'in', d: 'Auto mode selected' },
    { name: 'Reset_PB', type: 'BOOL', dir: 'in', d: 'Fault reset' },
    { name: 'Fill_Valve', type: 'BOOL', dir: 'out', d: 'Feeder valve' },
    { name: 'Level_Code', type: 'DINT', dir: 'out', d: '-1, 0, 1, 2, 3' },
    { name: 'Sensor_Fault', type: 'BOOL', dir: 'out', d: 'Latched illogical-state fault' },
    { name: 'Illogical', type: 'BOOL', dir: 'int', d: 'Switches disagree this scan' }],
  starter: `Illogical := (LS_Mid AND NOT LS_Low) OR (LS_High AND NOT LS_Mid);\n\n// latch / reset Sensor_Fault\n\n// Level_Code\n\n// Fill_Valve: start below low, seal in, stop at high\n`,
  hints: ['Latch the fault with IF Illogical THEN Sensor_Fault := 1; and only allow the reset in an ELSIF, so a reset can never win while the switches still disagree.', 'The valve is a seal-in: (NOT LS_Low OR Fill_Valve) AND NOT LS_High, ANDed with Auto and NOT Sensor_Fault. Using the old value of Fill_Valve is what keeps it open between the low and high switches.'],
  solution: `// a higher switch covered without the one below it\nIllogical := (LS_Mid AND NOT LS_Low) OR (LS_High AND NOT LS_Mid);\n\nIF Illogical THEN\n  Sensor_Fault := 1;\nELSIF Reset_PB THEN\n  Sensor_Fault := 0;\nEND_IF;\n\nIF Illogical THEN\n  Level_Code := -1;\nELSIF LS_High THEN\n  Level_Code := 3;\nELSIF LS_Mid THEN\n  Level_Code := 2;\nELSIF LS_Low THEN\n  Level_Code := 1;\nELSE\n  Level_Code := 0;\nEND_IF;\n\n// seal-in: start below low, stop at high\nFill_Valve := Auto AND NOT Sensor_Fault AND (NOT LS_Low OR Fill_Valve) AND NOT LS_High;\n`,
  tests: [
    { name: 'Fill from empty to high and draw down', steps: [[1, {}], [1, { Auto: true }], [1, { LS_Low: true }], [1, { LS_Mid: true }], [1, { LS_High: true }], [1, { LS_High: false }], [1, { LS_Mid: false }], [1, { LS_Low: false }], [1, { LS_Low: true }]] },
    { name: 'Failed switch latches the fault, reset refused until it agrees', hidden: true, steps: [[1, { Auto: true }], [1, { LS_Low: true }], [1, { LS_Mid: true }], [1, { LS_Low: false }], [2, { Reset_PB: true }], [1, { Reset_PB: false }], [1, { LS_Low: true }], [1, {}], [1, { Reset_PB: true }], [1, { Reset_PB: false }], [1, { LS_Mid: false }], [1, { LS_Low: false }], [1, { LS_High: true }], [1, { LS_High: false }]] },
    { name: 'Auto off mid-fill does not restart at mid level', hidden: true, steps: [[1, { Auto: true }], [1, { LS_Low: true }], [1, { Auto: false }], [1, { Auto: true }], [1, { LS_Mid: true }], [1, { LS_Mid: false }], [1, { LS_Low: false }], [1, { LS_Low: true }]] }]
},
{
  id: 'heater-power-share', title: 'Furnace heater zones under a kW demand limit', diff: 'Hard', topics: ['Arrays', 'Bit manipulation', 'Process control', 'Edge detection'],
  desc: `<p>A furnace has 4 heater zones but the supply can only carry <code>Max_kW</code>. Each zone asks for heat by setting a bit in <code>Req_Bits</code> (bit 0 = zone 0 … bit 3 = zone 3). Zone <i>z</i> draws <code>Zone_kW[z]</code> when it is on. Every scan, decide which zones may fire:</p>
<ul>
<li>Visit the 4 zones in priority order, starting at zone <code>Start_Zone</code> and wrapping round: <code>Start_Zone</code>, <code>Start_Zone</code>+1, … back to 0.</li>
<li>Grant a requesting zone if it fits: running total + <code>Zone_kW[z]</code> ≤ <code>Max_kW</code> (an exact fit is allowed). A zone that doesn't fit is <b>skipped</b>, and the zones after it are still tried, so a smaller zone further down can still get the power that is left.</li>
<li>Outputs: <code>Grant_Bits</code> (bit <i>z</i> set for each granted zone and nothing else), <code>Total_kW</code> (sum of the granted zones), <code>Shed_Count</code> (zones that asked but were refused).</li>
<li>So every zone gets its turn, priority rotates: each <b>rising edge</b> of <code>Rotate_Pulse</code> adds 1 to <code>Start_Zone</code>, wrapping 3 → 0. A held pulse rotates only once.</li>
</ul>
<p class="note">Example: Max 60 kW, zones 30, 20, 20, 10, all asking, Start_Zone 0 → zones 0 and 1 (50 kW), zone 2 would make 70 so it is skipped, zone 3 fits (60 kW). Grant_Bits = 2#1011 = 11, Shed_Count = 1.</p>`,
  tags: [
    { name: 'Req_Bits', type: 'DINT', dir: 'in', d: 'Bit z = zone z calls for heat' },
    { name: 'Zone_kW', type: 'REAL', dim: 4, dir: 'in', d: 'ARRAY[0..3] OF REAL, heater size' },
    { name: 'Max_kW', type: 'REAL', dir: 'in', d: 'Supply limit' },
    { name: 'Rotate_Pulse', type: 'BOOL', dir: 'in', d: 'Rotate priority (rising edge)' },
    { name: 'Grant_Bits', type: 'DINT', dir: 'out', d: 'Bit z = zone z may fire' },
    { name: 'Total_kW', type: 'REAL', dir: 'out', d: 'Granted load' },
    { name: 'Shed_Count', type: 'DINT', dir: 'out', d: 'Requests refused' },
    { name: 'Start_Zone', type: 'DINT', dir: 'out', d: 'Highest-priority zone, 0..3' },
    { name: 'Rotate_Prev', type: 'BOOL', dir: 'int', d: 'Rotate_Pulse last scan' },
    { name: 'i', type: 'DINT', dir: 'int', d: 'Loop counter' },
    { name: 'z', type: 'DINT', dir: 'int', d: 'Zone being visited' }],
  starter: `IF Rotate_Pulse AND NOT Rotate_Prev THEN\n  // rotate Start_Zone\nEND_IF;\nRotate_Prev := Rotate_Pulse;\n\nGrant_Bits := 0;\nTotal_kW := 0.0;\nShed_Count := 0;\nFOR i := 0 TO 3 DO\n  z := (Start_Zone + i) MOD 4;\n  // grant or shed zone z\nEND_FOR;\n`,
  hints: ['Clear Grant_Bits, Total_kW and Shed_Count before the loop every scan. If you only ever set bits, a zone that stops asking keeps its old grant.', 'Inside the loop, IF Req_Bits.[z] THEN test Total_kW + Zone_kW[z] <= Max_kW. If it fits, set Grant_Bits.[z] and add to the total; if not, count it as shed and carry on. Don\'t EXIT the loop at the first zone that doesn\'t fit.'],
  solution: `// rotate priority once per pulse\nIF Rotate_Pulse AND NOT Rotate_Prev THEN\n  Start_Zone := (Start_Zone + 1) MOD 4;\nEND_IF;\nRotate_Prev := Rotate_Pulse;\n\nGrant_Bits := 0;\nTotal_kW := 0.0;\nShed_Count := 0;\nFOR i := 0 TO 3 DO\n  z := (Start_Zone + i) MOD 4;\n  IF Req_Bits.[z] THEN\n    IF Total_kW + Zone_kW[z] <= Max_kW THEN\n      Grant_Bits.[z] := 1;\n      Total_kW := Total_kW + Zone_kW[z];\n    ELSE\n      // doesn't fit: skip it, keep trying the rest\n      Shed_Count := Shed_Count + 1;\n    END_IF;\n  END_IF;\nEND_FOR;\n`,
  tests: (() => { const P = [[1, { Rotate_Pulse: true }], [1, { Rotate_Pulse: false }]], kW = [30.0, 20.0, 20.0, 10.0]; return [
    { name: 'All zones asking, priority rotates', steps: [[1, { Zone_kW: kW, Max_kW: 60.0, Req_Bits: 15 }], ...P, ...P, ...P, ...P] },
    { name: 'Some zones asking, then none', steps: [[1, { Zone_kW: kW, Max_kW: 40.0, Req_Bits: 5 }], [1, { Req_Bits: 10 }], [1, { Req_Bits: 0 }]] },
    { name: 'Skip, don\'t stop, at a zone that doesn\'t fit', hidden: true, steps: [[1, { Zone_kW: [50.0, 40.0, 10.0, 5.0], Max_kW: 60.0, Req_Bits: 15 }], [1, { Max_kW: 45.0 }], [1, { Max_kW: 0.0 }], [1, { Max_kW: 200.0 }]] },
    { name: 'Held pulse rotates once, wraps 3 to 0', hidden: true, steps: [[1, { Zone_kW: kW, Max_kW: 30.0, Req_Bits: 15 }], [5, { Rotate_Pulse: true }], [1, { Rotate_Pulse: false }], ...P, ...P, ...P, ...P] }]; })()
},
{
  id: 'jog-run-control', title: 'Motor jog and run with a control relay', diff: 'Easy', topics: ['Interlocks', 'Seal-in', 'Boolean logic'],
  desc: `<p>A conveyor drive has a <code>Start_PB</code> for normal running and a <code>Jog_PB</code> the maintenance crew uses to inch the belt while lining it up. Jogging must <b>never</b> seal in: the belt runs only while <code>Jog_PB</code> is held.</p>
<ul>
<li><code>Permissive</code> = <code>Stop_PB</code> not pressed, no <code>Overload_Trip</code>, and <code>Guard_Closed</code>. Losing it stops the belt, run or jog.</li>
<li><code>Run_Latch</code> is the run control relay. <code>Start_PB</code> sets it and it seals itself in while <code>Permissive</code> holds. When it drops (stop, overload or guard opened), it stays off until <code>Start_PB</code> is pressed again, even after the guard is closed.</li>
<li><code>Jog_Active</code> = <code>Jog_PB</code> held, <code>Permissive</code>, and <code>Run_Latch</code> off. Jog is ignored while the belt is already running.</li>
<li><code>Motor_Run</code> = <code>Run_Latch</code> OR <code>Jog_Active</code>.</li>
</ul>
<p class="note">Both push-buttons read TRUE while pressed. Work out <code>Permissive</code> first, then <code>Run_Latch</code>, then <code>Jog_Active</code>, then <code>Motor_Run</code>.</p>`,
  tags: [
    { name: 'Start_PB', type: 'BOOL', dir: 'in', d: 'TRUE while Start is pressed' },
    { name: 'Stop_PB', type: 'BOOL', dir: 'in', d: 'TRUE while Stop is pressed' },
    { name: 'Jog_PB', type: 'BOOL', dir: 'in', d: 'TRUE while Jog is pressed' },
    { name: 'Overload_Trip', type: 'BOOL', dir: 'in', d: 'Overload relay tripped' },
    { name: 'Guard_Closed', type: 'BOOL', dir: 'in', d: 'Guard door switch made' },
    { name: 'Run_Latch', type: 'BOOL', dir: 'out', d: 'Run control relay (seals in)' },
    { name: 'Jog_Active', type: 'BOOL', dir: 'out', d: 'Jogging right now' },
    { name: 'Motor_Run', type: 'BOOL', dir: 'out', d: 'Motor contactor' },
    { name: 'Permissive', type: 'BOOL', dir: 'int', d: 'OK to run or jog' }],
  starter: `Permissive := NOT Stop_PB AND NOT Overload_Trip AND Guard_Closed;\n\n// Run_Latch: Start sets it, it seals itself in\n\n// Jog_Active: only while Jog is held\n\nMotor_Run := ;\n`,
  hints: ['Seal in the control relay, not the motor: Run_Latch := (Start_PB OR Run_Latch) AND Permissive. If you seal in Motor_Run instead, a jog becomes a run.', 'Jog_Active has no seal-in contact at all: Jog_PB AND Permissive AND NOT Run_Latch. Then Motor_Run is just the OR of the two.'],
  solution: `// everything that must hold to run or jog
Permissive := NOT Stop_PB AND NOT Overload_Trip AND Guard_Closed;

// run control relay: seals itself in, never through the jog
Run_Latch := (Start_PB OR Run_Latch) AND Permissive;

// jog: no seal-in, ignored while running
Jog_Active := Jog_PB AND Permissive AND NOT Run_Latch;

Motor_Run := Run_Latch OR Jog_Active;
`,
  tests: [
    { name: 'Jog runs only while held', steps: [[2, { Guard_Closed: true }], [3, { Jog_PB: true }], [3, { Jog_PB: false }]] },
    { name: 'Start seals in, Stop stops', steps: [[1, { Guard_Closed: true }], [1, { Start_PB: true }], [3, { Start_PB: false }], [1, { Stop_PB: true }], [2, { Stop_PB: false }]] },
    { name: 'A long jog still never seals in; jog ignored while running', hidden: true, steps: [[1, { Guard_Closed: true }], [8, { Jog_PB: true }], [3, { Jog_PB: false }], [2, { Start_PB: true }], [2, { Start_PB: false }], [3, { Jog_PB: true }], [3, { Jog_PB: false }], [1, { Stop_PB: true }], [2, { Stop_PB: false }]] },
    { name: 'Guard and overload: stop, refuse jog, no restart on reset', hidden: true, steps: [[1, { Guard_Closed: true }], [1, { Start_PB: true }], [2, { Start_PB: false }], [2, { Guard_Closed: false }], [2, { Jog_PB: true }], [2, { Jog_PB: false, Guard_Closed: true }], [2, {}], [1, { Start_PB: true }], [1, { Start_PB: false }], [2, { Overload_Trip: true }], [2, { Jog_PB: true }], [2, { Jog_PB: false, Overload_Trip: false }], [2, {}]] }]
},
{
  id: 'trapezoid-move', title: 'Point-to-point move with a trapezoidal profile', diff: 'Hard', topics: ['Motion', 'REAL math', 'Edge detection', 'Sequencing'],
  desc: `<p>A furnace charge car is driven by a servo, and you write the motion planner that turns a target into a smooth position command. The car speeds up at <code>Accel</code>, cruises at <code>Max_Vel</code>, and slows down at the same rate so it lands exactly on the target. A short move never reaches <code>Max_Vel</code> and makes a triangle instead.</p>
<p>The routine runs in a <b>100 ms periodic task</b>. <code>Accel</code> (mm/s²) and <code>Max_Vel</code> (mm/s) are always positive. Speeds below are unsigned; <code>Dir</code> is +1.0 or −1.0.</p>
<ul>
<li><b>Start:</b> on the rising edge of <code>Move_Cmd</code>, if not <code>In_Motion</code> and <code>Halt</code> is off: latch <code>Goal</code> := <code>Target_Pos</code>, clear <code>Done</code> and <code>Stopping</code>. If <code>Goal</code> is above <code>Cmd_Pos</code> set <code>Dir</code> := 1.0 and <code>In_Motion</code>; if below, <code>Dir</code> := −1.0 and <code>In_Motion</code>; if equal, just set <code>Done</code>. An edge during a move is ignored, and so are changes to <code>Target_Pos</code>.</li>
<li><b>Each scan while In_Motion</b>, in this order:
<ol>
<li>If <code>Halt</code> is on, latch <code>Stopping</code>.</li>
<li><code>Remaining</code> := (<code>Goal</code> − <code>Cmd_Pos</code>) × <code>Dir</code>, and <code>dV</code> := <code>Accel</code> / 10.0.</li>
<li><code>Braking</code> := <code>Stopping</code> OR <code>Remaining</code> ≤ <code>Speed</code>² / (2 × <code>Accel</code>). If braking, <code>Speed</code> := <code>Speed</code> − <code>dV</code>; otherwise <code>Speed</code> := <code>Speed</code> + <code>dV</code>, clamped to <code>Max_Vel</code>.</li>
<li>If <code>Stopping</code> and <code>Speed</code> ≤ 0.0: <code>Speed</code> := 0.0, clear <code>In_Motion</code>, and stop here (the move is abandoned, <code>Done</code> stays off).</li>
<li>Otherwise, if <code>Speed</code> &lt; <code>dV</code> set it to <code>dV</code> (a creep speed, so the car always arrives). <code>Step</code> := <code>Speed</code> / 10.0. If <code>Step</code> ≥ <code>Remaining</code>: <code>Cmd_Pos</code> := <code>Goal</code> exactly, <code>Speed</code> := 0.0, clear <code>In_Motion</code>, set <code>Done</code>. Otherwise <code>Cmd_Pos</code> := <code>Cmd_Pos</code> + <code>Dir</code> × <code>Step</code>.</li>
</ol></li>
<li><code>Cmd_Vel</code> := <code>Dir</code> × <code>Speed</code> every scan (signed, 0 when stopped).</li>
</ul>
<p class="note">The scan that sees the edge also takes the first step. Example: Accel 100, Max_Vel 200 gives dV = 10 mm/s per scan; the first three scans move 1, 2 and 3 mm.</p>`,
  tags: [
    { name: 'Move_Cmd', type: 'BOOL', dir: 'in', d: 'Rising edge starts a move' },
    { name: 'Halt', type: 'BOOL', dir: 'in', d: 'Ramp to a stop and abandon the move' },
    { name: 'Target_Pos', type: 'REAL', dir: 'in', d: 'Target, mm' },
    { name: 'Max_Vel', type: 'REAL', dir: 'in', d: 'Cruise speed, mm/s' },
    { name: 'Accel', type: 'REAL', dir: 'in', d: 'Accel and decel, mm/s²' },
    { name: 'Cmd_Pos', type: 'REAL', dir: 'out', d: 'Position command, mm' },
    { name: 'Cmd_Vel', type: 'REAL', dir: 'out', d: 'Signed velocity, mm/s' },
    { name: 'In_Motion', type: 'BOOL', dir: 'out', d: 'Move in progress' },
    { name: 'Done', type: 'BOOL', dir: 'out', d: 'Arrived at the goal' },
    { name: 'Move_Prev', type: 'BOOL', dir: 'int', d: 'Edge storage' },
    { name: 'Stopping', type: 'BOOL', dir: 'int', d: 'Halt seen during this move' },
    { name: 'Braking', type: 'BOOL', dir: 'int', d: 'Slowing down this scan' },
    { name: 'Goal', type: 'REAL', dir: 'int', d: 'Latched target' },
    { name: 'Dir', type: 'REAL', dir: 'int', d: '+1.0 or -1.0' },
    { name: 'Speed', type: 'REAL', dir: 'int', d: 'Unsigned speed, mm/s' },
    { name: 'Remaining', type: 'REAL', dir: 'int', d: 'Distance to go, mm' },
    { name: 'dV', type: 'REAL', dir: 'int', d: 'Speed change per scan' },
    { name: 'Step', type: 'REAL', dir: 'int', d: 'Distance this scan, mm' }],
  starter: `// start a move on the rising edge of Move_Cmd\nIF Move_Cmd AND NOT Move_Prev AND NOT In_Motion AND NOT Halt THEN\n  Goal := Target_Pos;\n  // set Dir and In_Motion, or Done if already there\nEND_IF;\nMove_Prev := Move_Cmd;\n\nIF In_Motion THEN\n  Remaining := (Goal - Cmd_Pos) * Dir;\n  // brake or accelerate, then take one step\nEND_IF;\n`,
  hints: ['Work in an unsigned Speed and an unsigned Remaining (multiplying by Dir flips a reverse move positive). Then one set of comparisons handles both directions, and only the final position update uses Dir.', 'The stopping distance at speed v with deceleration a is v² / (2a). Start braking as soon as the distance left is no more than that. The last step must land on Goal itself, not Cmd_Pos + Step, or the car overshoots and never sets Done.'],
  solution: `// start a move on the rising edge
IF Move_Cmd AND NOT Move_Prev AND NOT In_Motion AND NOT Halt THEN
  Goal := Target_Pos;
  Done := 0;
  Stopping := 0;
  IF Goal > Cmd_Pos THEN
    Dir := 1.0;
    In_Motion := 1;
  ELSIF Goal < Cmd_Pos THEN
    Dir := -1.0;
    In_Motion := 1;
  ELSE
    Done := 1;
  END_IF;
END_IF;
Move_Prev := Move_Cmd;

IF In_Motion THEN
  IF Halt THEN
    Stopping := 1;
  END_IF;
  // unsigned distance to go, speed change per 100 ms scan
  Remaining := (Goal - Cmd_Pos) * Dir;
  dV := Accel / 10.0;
  Braking := Stopping OR (Remaining <= Speed * Speed / (2.0 * Accel));
  IF Braking THEN
    Speed := Speed - dV;
  ELSE
    Speed := Speed + dV;
    IF Speed > Max_Vel THEN
      Speed := Max_Vel;
    END_IF;
  END_IF;

  IF Stopping AND Speed <= 0.0 THEN
    // halted short of the goal
    Speed := 0.0;
    In_Motion := 0;
  ELSE
    IF Speed < dV THEN
      Speed := dV;   // creep so the car always arrives
    END_IF;
    Step := Speed / 10.0;
    IF Step >= Remaining THEN
      Cmd_Pos := Goal;   // land exactly
      Speed := 0.0;
      In_Motion := 0;
      Done := 1;
    ELSE
      Cmd_Pos := Cmd_Pos + Dir * Step;
    END_IF;
  END_IF;
END_IF;

Cmd_Vel := Dir * Speed;
`,
  tests: (() => { const SET = { Max_Vel: 200.0, Accel: 100.0 }, GO = [[1, { Move_Cmd: true }], [1, { Move_Cmd: false }]]; return [
    { name: 'Full trapezoid 0 → 500 mm', steps: [[1, { ...SET, Target_Pos: 500.0 }], ...GO, [8, {}], [12, {}], [6, {}], [8, {}], [8, {}], [5, {}]] },
    { name: 'Short move makes a triangle', steps: [[1, { ...SET, Target_Pos: 100.0 }], ...GO, [5, {}], [5, {}], [5, {}], [5, {}]] },
    { name: 'Reverse move, then a move to where it already is', hidden: true, steps: [[1, { ...SET, Target_Pos: 300.0 }], ...GO, [40, {}], [1, { Target_Pos: -50.0 }], ...GO, [10, {}], [15, {}], [10, {}], [20, {}], ...GO, [2, {}]] },
    { name: 'Halt mid-move ramps down short; a held Move_Cmd does not restart', hidden: true, steps: [[1, { ...SET, Target_Pos: 1000.0 }], ...GO, [25, {}], [1, { Halt: true }], [1, { Halt: false }], [8, {}], [15, {}], [1, { Halt: true, Move_Cmd: true }], [3, { Halt: false }], [1, { Move_Cmd: false }], [1, { Move_Cmd: true }], [30, {}], [30, {}], [5, { Target_Pos: 0.0 }], [10, {}], [1, { Move_Cmd: false }], [1, { Move_Cmd: true }], [10, {}]] },
    { name: 'Edge during a move and target change are ignored', hidden: true, steps: [[1, { ...SET, Target_Pos: 200.0 }], ...GO, [5, { Target_Pos: 900.0 }], ...GO, [10, {}], [30, {}]] }]; })()
},
// ---------------- 2026-12-21 ----------------
{
  id: 'star-delta-starter', title: 'Star-delta (wye-delta) starter with open transition', diff: 'Medium', topics: ['Timers', 'Interlocks', 'Sequencing'],
  desc: `<p>A large quench-tank circulation pump is started star-delta to cut the inrush current. The motor starts in <b>star</b> (wye) at reduced voltage, then switches to <b>delta</b> for full running torque. Star and delta must <b>never</b> be closed together: that is a dead short across the supply.</p>
<ul>
<li><code>Run_Latch</code> is a seal-in: <code>Start_PB</code> starts it, and it drops when <code>Stop_PB</code> is pressed, when <code>OL_OK</code> goes FALSE (overload tripped), or when <code>Transfer_Fault</code> is on. A start press is ignored while any of those is true.</li>
<li><code>Main_K</code> is on whenever <code>Run_Latch</code> is on.</li>
<li><b>Star phase:</b> <code>Star_K</code> is on for the first <b>5 s</b> of a run.</li>
<li><b>Open transition:</b> after the 5 s, <code>Star_K</code> drops and there is a <b>0.5 s</b> dead time with neither star nor delta on, so the star contactor's arc can clear.</li>
<li><b>Delta phase:</b> after the dead time, <code>Delta_K</code> comes on and stays on for the rest of the run.</li>
<li><code>Star_Aux</code> is the star contactor's auxiliary contact. Whenever the dead time is complete (the point where delta should be on) and <code>Star_Aux</code> is still TRUE, the star contactor has welded: latch <code>Transfer_Fault</code>, drop the run and never close <code>Delta_K</code>. <code>Star_Aux</code> being on during the star phase is normal.</li>
<li><code>Reset_PB</code> clears <code>Transfer_Fault</code>. The pump only restarts on a new <code>Start_PB</code> press.</li>
<li>Every stop starts over: the next run begins with a full 5 s in star.</li>
</ul>
<p class="note">Scan time is 50 ms. Time the phases with <code>Star_Tmr</code> (TONR, 5000 ms) and <code>Gap_Tmr</code> (TONR, 500 ms).</p>`,
  tags: [
    { name: 'Start_PB', type: 'BOOL', dir: 'in', d: 'Start push button' },
    { name: 'Stop_PB', type: 'BOOL', dir: 'in', d: 'TRUE while pressed' },
    { name: 'OL_OK', type: 'BOOL', dir: 'in', d: 'Overload relay healthy' },
    { name: 'Star_Aux', type: 'BOOL', dir: 'in', d: 'Star contactor aux contact (TRUE = closed)' },
    { name: 'Reset_PB', type: 'BOOL', dir: 'in', d: 'Fault reset' },
    { name: 'Main_K', type: 'BOOL', dir: 'out', d: 'Main contactor' },
    { name: 'Star_K', type: 'BOOL', dir: 'out', d: 'Star contactor' },
    { name: 'Delta_K', type: 'BOOL', dir: 'out', d: 'Delta contactor' },
    { name: 'Transfer_Fault', type: 'BOOL', dir: 'out', d: 'Star contactor welded, latched' },
    { name: 'Run_Latch', type: 'BOOL', dir: 'int', d: 'Run seal-in' },
    { name: 'Star_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, 5 s star phase' },
    { name: 'Gap_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, 0.5 s dead time' }],
  starter: `IF Reset_PB THEN\n  Transfer_Fault := 0;\nEND_IF;\n\nRun_Latch := (Start_PB OR Run_Latch) AND NOT Stop_PB AND OL_OK AND NOT Transfer_Fault;\n\nStar_Tmr.PRE := 5000;\nGap_Tmr.PRE := 500;\n`,
  hints: ['Chain the timers: Star_Tmr is enabled by Run_Latch, and Gap_Tmr is enabled by Star_Tmr.DN. A TONR resets as soon as its enable drops, so a stop resets both.', 'Star_K = Run_Latch AND NOT Star_Tmr.DN. Delta_K = Run_Latch AND Gap_Tmr.DN. Check Gap_Tmr.DN AND Star_Aux before you write the outputs, and drop Run_Latch in the same IF, so Delta_K never gets even one scan on a welded star.'],
  solution: `// fault reset first, so a fault set below holds until the next reset
IF Reset_PB THEN
  Transfer_Fault := 0;
END_IF;

// seal-in
Run_Latch := (Start_PB OR Run_Latch) AND NOT Stop_PB AND OL_OK AND NOT Transfer_Fault;

// 5 s in star, then 0.5 s dead time
Star_Tmr.PRE := 5000;
Star_Tmr.TimerEnable := Run_Latch;
TONR(Star_Tmr);

Gap_Tmr.PRE := 500;
Gap_Tmr.TimerEnable := Star_Tmr.DN;
TONR(Gap_Tmr);

// star still closed when delta is due: welded contactor
IF Gap_Tmr.DN AND Star_Aux THEN
  Transfer_Fault := 1;
  Run_Latch := 0;
END_IF;

Main_K := Run_Latch;
Star_K := Run_Latch AND NOT Star_Tmr.DN;
Delta_K := Run_Latch AND Gap_Tmr.DN;
`,
  tests: [
    { name: 'Start in star, dead time, delta, stop', dt: 50, steps: [[5, { OL_OK: true }], [2, { Start_PB: true }], [3, { Start_PB: false }], [50, {}], [50, {}], [20, {}], [40, {}], [5, { Stop_PB: true }], [10, { Stop_PB: false }]] },
    { name: 'Stop in star restarts the full 5 s; overload in delta', hidden: true, dt: 50, steps: [[5, { OL_OK: true }], [2, { Start_PB: true }], [60, { Start_PB: false }], [3, { Stop_PB: true }], [5, { Stop_PB: false }], [2, { Start_PB: true }], [60, { Start_PB: false }], [30, {}], [8, {}], [20, {}], [5, { OL_OK: false }], [10, { OL_OK: true }]] },
    { name: 'Welded star contactor faults instead of closing delta', hidden: true, dt: 50, steps: [[5, { OL_OK: true }], [2, { Start_PB: true }], [30, { Start_PB: false }], [30, { Star_Aux: true }], [50, {}], [10, {}], [2, { Start_PB: true }], [5, { Start_PB: false }], [3, { Reset_PB: true, Star_Aux: false }], [10, { Reset_PB: false }], [2, { Start_PB: true }], [40, { Start_PB: false }], [80, {}]] }]
},
{
  id: 'rolling-ppm', title: 'Parts per minute over a rolling window', diff: 'Hard', topics: ['Counters', 'Arrays', 'Timers', 'Production tracking'],
  desc: `<p>The line display shows parts per minute for a packaging conveyor. A plain "count for a minute, then clear" jumps around and is up to a minute out of date, so instead the minute is split into four <b>15 s buckets</b>. Every 15 s the newest bucket is closed and the oldest falls out of the window.</p>
<ul>
<li>Count each part on the <b>rising edge</b> of <code>Part_PE</code> (a long box blocking the eye is one part). Each part adds 1 to the open bucket <code>Cur_Count</code> and to <code>Total_Parts</code> straight away.</li>
<li>Every 15 s (when <code>Bucket_Tmr</code> is done): shift the closed buckets one place, <code>Buckets[3]</code> ← <code>Buckets[2]</code> ← <code>Buckets[1]</code> ← <code>Buckets[0]</code>, put <code>Cur_Count</code> into <code>Buckets[0]</code>, clear <code>Cur_Count</code> and restart the timer. The old <code>Buckets[3]</code> is dropped.</li>
<li><code>PPM</code> = the sum of the four closed buckets, worked out when a bucket closes and held until the next close. Before four buckets have closed it is the sum of those closed so far.</li>
<li><code>Window_Full</code> turns on once four buckets have closed since the start or the last reset.</li>
<li><code>Peak_PPM</code> is the highest <code>PPM</code> seen while <code>Window_Full</code> is on.</li>
<li>While <code>Reset_PB</code> is held, clear everything (buckets, <code>Cur_Count</code>, <code>PPM</code>, <code>Peak_PPM</code>, <code>Total_Parts</code>, <code>Window_Full</code>) and hold the timer at zero. Releasing it starts a fresh 15 s bucket.</li>
</ul>
<p class="note">Scan time is 250 ms. <code>Bucket_Tmr</code> is a TONR with a 15000 ms preset that runs all the time except during a reset. One way to restart it: set <code>Bucket_Tmr.Reset := 1</code>, call <code>TONR(Bucket_Tmr)</code> again, then set <code>Reset</code> back to 0.</p>`,
  tags: [
    { name: 'Part_PE', type: 'BOOL', dir: 'in', d: 'Photo-eye, TRUE while blocked' },
    { name: 'Reset_PB', type: 'BOOL', dir: 'in', d: 'Clear the counts' },
    { name: 'PPM', type: 'DINT', dir: 'out', d: 'Parts in the last minute' },
    { name: 'Peak_PPM', type: 'DINT', dir: 'out', d: 'Best full-minute rate' },
    { name: 'Total_Parts', type: 'DINT', dir: 'out', d: 'Parts since reset' },
    { name: 'Window_Full', type: 'BOOL', dir: 'out', d: 'A full minute of data' },
    { name: 'Buckets', type: 'DINT', dim: 4, dir: 'int', d: 'ARRAY[0..3], closed buckets, [0] newest' },
    { name: 'Cur_Count', type: 'DINT', dir: 'int', d: 'Parts in the open bucket' },
    { name: 'Filled', type: 'DINT', dir: 'int', d: 'Buckets closed since reset (0–4)' },
    { name: 'PE_Prev', type: 'BOOL', dir: 'int', d: 'Edge memory' },
    { name: 'PE_Edge', type: 'BOOL', dir: 'int', d: 'One-scan part pulse' },
    { name: 'i', type: 'DINT', dir: 'int', d: 'Loop index' },
    { name: 'Bucket_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, 15 s bucket' }],
  starter: `PE_Edge := Part_PE AND NOT PE_Prev;\nPE_Prev := Part_PE;\n\nBucket_Tmr.PRE := 15000;\nBucket_Tmr.TimerEnable := NOT Reset_PB;\nTONR(Bucket_Tmr);\n\nIF Bucket_Tmr.DN THEN\n  // close the bucket\nEND_IF;\n`,
  hints: ['Shift from the top down: FOR i := 3 TO 1 BY -1 DO Buckets[i] := Buckets[i - 1]; END_FOR; then Buckets[0] := Cur_Count. Looping upward copies Buckets[0] into every slot.', 'Count closes in Filled and stop at 4. Re-add all four buckets into PPM after each close, and only compare against Peak_PPM once Filled has reached 4.'],
  solution: `// one count per part
PE_Edge := Part_PE AND NOT PE_Prev;
PE_Prev := Part_PE;

IF Reset_PB THEN
  FOR i := 0 TO 3 DO
    Buckets[i] := 0;
  END_FOR;
  Cur_Count := 0;
  Filled := 0;
  PPM := 0;
  Peak_PPM := 0;
  Total_Parts := 0;
  Window_Full := 0;
ELSIF PE_Edge THEN
  Cur_Count := Cur_Count + 1;
  Total_Parts := Total_Parts + 1;
END_IF;

// free-running 15 s bucket clock
Bucket_Tmr.PRE := 15000;
Bucket_Tmr.TimerEnable := NOT Reset_PB;
Bucket_Tmr.Reset := 0;
TONR(Bucket_Tmr);

IF Bucket_Tmr.DN THEN
  // close the bucket: shift from the top down, newest into [0]
  FOR i := 3 TO 1 BY -1 DO
    Buckets[i] := Buckets[i - 1];
  END_FOR;
  Buckets[0] := Cur_Count;
  Cur_Count := 0;
  IF Filled < 4 THEN
    Filled := Filled + 1;
  END_IF;

  PPM := 0;
  FOR i := 0 TO 3 DO
    PPM := PPM + Buckets[i];
  END_FOR;
  Window_Full := Filled >= 4;
  IF Window_Full AND PPM > Peak_PPM THEN
    Peak_PPM := PPM;
  END_IF;

  // restart the clock
  Bucket_Tmr.Reset := 1;
  TONR(Bucket_Tmr);
  Bucket_Tmr.Reset := 0;
END_IF;
`,
  // a bucket's worth of steps starting mid-bucket: n parts (one scan on, one off), then idle to mid next bucket
  tests: (() => { const unit = (n) => [...[].concat(...Array.from({ length: n }, () => [[1, { Part_PE: true }], [1, { Part_PE: false }]])), [60 - 2 * n, {}]], run = (ns) => [].concat(...ns.map(unit)); return [
    { name: 'Four buckets fill the window, then one rolls off', dt: 250, steps: [[30, {}], ...run([3, 5, 2, 6, 0, 0])] },
    { name: 'Uneven buckets roll through the window; the peak holds', hidden: true, dt: 250, steps: [[30, {}], ...run([8, 1, 7, 2, 0, 0, 4, 0, 0, 0, 0])] },
    { name: 'A long box counts once; reset clears and restarts the clock', hidden: true, dt: 250, steps: [[30, {}], [20, { Part_PE: true }], [40, { Part_PE: false }], ...run([4, 4, 4, 4]), [4, { Reset_PB: true }], [26, { Reset_PB: false }], ...run([2, 0, 3, 1, 5])] }]; })()
},
{
  id: 'mov-travel-timeout', title: 'Motor-operated valve with travel timeout', diff: 'Medium', topics: ['Interlocks', 'Timers', 'Alarms', 'Status codes'],
  desc: `<p>A motor-operated isolation valve (MOV) on a pump skid is driven by two contactors: <code>Open_Out</code> runs the actuator open and <code>Close_Out</code> runs it closed. Limit switches <code>Open_LS</code> and <code>Closed_LS</code> are made at the ends of travel. A healthy stroke takes about 5 s, so if the valve hasn't reached its end in <b>8 s</b> it is stuck or the linkage has slipped.</p>
<ul>
<li>A press of <code>Open_PB</code> starts the valve opening, and it keeps running after the button is released. <code>Close_PB</code> does the same for closing.</li>
<li>A direction will <b>not</b> start if: its own limit switch is already made, the valve is moving the other way, the other button is pressed at the same time, or <code>Travel_Fault</code> is on.</li>
<li>Opening stops when <code>Open_LS</code> makes. Closing stops when <code>Closed_LS</code> makes. <code>Stop_PB</code> stops either direction.</li>
<li><code>Travel_Tmr</code> times every stroke from zero: it runs while either output is on and resets whenever the valve stops. If it reaches 8 s, latch <code>Travel_Fault</code> and drop both outputs on that scan.</li>
<li><code>Reset_PB</code> clears <code>Travel_Fault</code>. It does not restart the valve: the operator presses Open or Close again.</li>
<li><code>Valve_Pos</code> is a status code for the HMI: <b>1</b> = closed (only <code>Closed_LS</code> made), <b>2</b> = open (only <code>Open_LS</code> made), <b>3</b> = both switches made (switch fault), <b>0</b> = neither (in travel or stopped mid-stroke).</li>
</ul>
<p class="note">Scan time is 100 ms. <code>Travel_Tmr</code> is a TONR with an 8000 ms preset.</p>`,
  tags: [
    { name: 'Open_PB', type: 'BOOL', dir: 'in', d: 'Momentary open command' },
    { name: 'Close_PB', type: 'BOOL', dir: 'in', d: 'Momentary close command' },
    { name: 'Stop_PB', type: 'BOOL', dir: 'in', d: 'TRUE while pressed' },
    { name: 'Reset_PB', type: 'BOOL', dir: 'in', d: 'Fault reset' },
    { name: 'Open_LS', type: 'BOOL', dir: 'in', d: 'Fully-open limit switch' },
    { name: 'Closed_LS', type: 'BOOL', dir: 'in', d: 'Fully-closed limit switch' },
    { name: 'Open_Out', type: 'BOOL', dir: 'out', d: 'Open contactor' },
    { name: 'Close_Out', type: 'BOOL', dir: 'out', d: 'Close contactor' },
    { name: 'Travel_Fault', type: 'BOOL', dir: 'out', d: 'Latched: stroke took over 8 s' },
    { name: 'Valve_Pos', type: 'DINT', dir: 'out', d: '0 mid, 1 closed, 2 open, 3 both made' },
    { name: 'Travel_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, 8000 ms stroke watchdog' }],
  starter: `IF Reset_PB THEN\n  Travel_Fault := 0;\nEND_IF;\n\n// start each direction, then stop it at its limit\n\nTravel_Tmr.PRE := 8000;\nTravel_Tmr.TimerEnable := Open_Out OR Close_Out;\nTONR(Travel_Tmr);\n`,
  hints: ['Use IF ... THEN Open_Out := 1 for the start (with all the "will not start" checks) and a separate IF Stop_PB OR Open_LS THEN Open_Out := 0 for the stop. Put the stops after the starts so a stop always wins.', 'Enable the TONR from Open_Out OR Close_Out. Because it is a TONR (not a retentive timer) it clears every time the valve stops, so each stroke gets the full 8 s.'],
  solution: `IF Reset_PB THEN
  Travel_Fault := 0;
END_IF;

// start: not already there, not moving the other way, no fault
IF Open_PB AND NOT Close_PB AND NOT Close_Out AND NOT Open_LS AND NOT Travel_Fault THEN
  Open_Out := 1;
END_IF;
IF Close_PB AND NOT Open_PB AND NOT Open_Out AND NOT Closed_LS AND NOT Travel_Fault THEN
  Close_Out := 1;
END_IF;

// stop at the limit or on Stop
IF Stop_PB OR Open_LS THEN
  Open_Out := 0;
END_IF;
IF Stop_PB OR Closed_LS THEN
  Close_Out := 0;
END_IF;

// stroke watchdog, fresh for every stroke
Travel_Tmr.PRE := 8000;
Travel_Tmr.TimerEnable := Open_Out OR Close_Out;
TONR(Travel_Tmr);

IF Travel_Tmr.DN THEN
  Travel_Fault := 1;
  Open_Out := 0;
  Close_Out := 0;
END_IF;

// HMI position code
IF Open_LS AND Closed_LS THEN
  Valve_Pos := 3;
ELSIF Open_LS THEN
  Valve_Pos := 2;
ELSIF Closed_LS THEN
  Valve_Pos := 1;
ELSE
  Valve_Pos := 0;
END_IF;
`,
  tests: [
    { name: 'Open, then close, normal strokes', dt: 100, steps: [[3, { Closed_LS: true }], [2, { Open_PB: true }], [3, { Open_PB: false }], [10, { Closed_LS: false }], [30, {}], [5, { Open_LS: true }], [2, { Close_PB: true }], [3, { Close_PB: false }], [20, { Open_LS: false }], [10, { Closed_LS: true }]] },
    { name: 'Stuck valve faults at 8 s; a stopped stroke restarts with a fresh 8 s', hidden: true, dt: 100, steps: [[3, { Closed_LS: true }], [2, { Open_PB: true }], [3, { Open_PB: false }], [50, {}], [40, {}], [3, { Open_PB: true }], [3, { Open_PB: false, Reset_PB: true }], [3, { Reset_PB: false }], [2, { Open_PB: true }], [3, { Open_PB: false, Closed_LS: false }], [55, {}], [3, { Stop_PB: true }], [3, { Stop_PB: false }], [2, { Open_PB: true }], [3, { Open_PB: false }], [50, {}], [5, { Open_LS: true }]] },
    { name: 'Already open, opposite button while moving, both switches made', hidden: true, dt: 100, steps: [[3, { Open_LS: true }], [3, { Open_PB: true }], [3, { Open_PB: false }], [2, { Close_PB: true }], [3, { Close_PB: false, Open_LS: false }], [3, { Open_PB: true }], [10, { Open_PB: false }], [10, { Closed_LS: true }], [3, { Close_PB: true, Open_PB: true }], [3, { Close_PB: false, Open_PB: false, Closed_LS: false }], [3, { Open_PB: true, Close_PB: true }], [5, { Open_PB: false, Close_PB: false, Open_LS: true, Closed_LS: true }], [3, { Open_LS: false }]] }]
},
{
  id: 'pulse-jet-cleaning', title: 'Dust collector pulse-jet cleaning sequencer', diff: 'Hard', topics: ['CASE sequencing', 'Hysteresis', 'Bit manipulation', 'Timers'],
  desc: `<p>A baghouse dust collector on a furnace exhaust has 8 rows of filter bags. Each row has a solenoid valve that fires a short blast of compressed air down the bags to knock the dust cake off. The valves are wired to one output word: bit <i>n</i> of <code>Valve_Word</code> drives row <i>n</i> (0–7). Cleaning is <b>on demand</b>, driven by the pressure drop across the bags, <code>DP_inH2O</code>.</p>
<ul>
<li><b>Demand</b> (hysteresis): <code>Demand</code> turns on when <code>DP_inH2O</code> ≥ 4.0 and off when it is ≤ 2.5. In between it keeps its last state. While <code>Enable</code> (fan running) is off, <code>Demand</code> is off.</li>
<li>Use <code>Step</code> with CASE: <b>0</b> = idle, <b>1</b> = pulse, <b>2</b> = gap.
  <ul>
  <li>Idle: when <code>Demand</code> is on, go straight to pulse.</li>
  <li>Pulse: valve <code>Valve_Idx</code> is on. After 1 s (<code>Pulse_Tmr</code>), advance <code>Valve_Idx</code> to the next row and go to gap. After row 7 comes row 0, and that wrap adds 1 to <code>Cycles</code>.</li>
  <li>Gap: all valves off for 4 s (<code>Gap_Tmr</code>) so the air header can recover. Then pulse again if <code>Demand</code> is still on, otherwise go idle.</li>
  </ul></li>
<li>A pulse that has started always finishes, even if <code>Demand</code> drops during it.</li>
<li><b>Resume, don't restart.</b> <code>Valve_Idx</code> is kept between demands, so the next clean starts at the row after the last one fired. (Restarting from row 0 every time cleans the first rows to death and never reaches the last.)</li>
<li>If <code>Enable</code> goes off, go idle and turn all valves off at once. A pulse cut short does not advance <code>Valve_Idx</code>.</li>
<li><code>Valve_Word</code> has at most one bit on: bit <code>Valve_Idx</code> during a pulse, otherwise 0. <code>Cleaning</code> is on whenever <code>Step</code> is not 0.</li>
</ul>
<p class="note">Scan time is 100 ms. <code>Pulse_Tmr</code> (1000 ms) and <code>Gap_Tmr</code> (4000 ms) are TONRs. Enable each one only in its own step, so it resets as soon as the step changes. Indirect bit syntax: <code>Valve_Word.[Valve_Idx] := 1;</code></p>`,
  tags: [
    { name: 'Enable', type: 'BOOL', dir: 'in', d: 'Collector fan running' },
    { name: 'DP_inH2O', type: 'REAL', dir: 'in', d: 'Bag differential pressure, inH2O' },
    { name: 'Demand', type: 'BOOL', dir: 'out', d: 'Cleaning wanted (4.0 on / 2.5 off)' },
    { name: 'Cleaning', type: 'BOOL', dir: 'out', d: 'Sequence active' },
    { name: 'Valve_Word', type: 'DINT', dir: 'out', d: 'Bit n = row n solenoid' },
    { name: 'Valve_Idx', type: 'DINT', dir: 'out', d: 'Row to fire next (0–7)' },
    { name: 'Cycles', type: 'DINT', dir: 'out', d: 'Full passes through all 8 rows' },
    { name: 'Step', type: 'DINT', dir: 'int', d: '0 idle, 1 pulse, 2 gap' },
    { name: 'Pulse_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, 1000 ms' },
    { name: 'Gap_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, 4000 ms' }],
  starter: `// demand with hysteresis\n\nPulse_Tmr.PRE := 1000;\nPulse_Tmr.TimerEnable := Enable AND (Step = 1);\nTONR(Pulse_Tmr);\n\nCASE Step OF\n  0: ;\n  1: ;\n  2: ;\nEND_CASE;\n\nValve_Word := 0;\n`,
  hints: ['Hysteresis is IF / ELSIF with no ELSE: set at ≥ 4.0, clear at ≤ 2.5, and between them nothing is written, so Demand keeps its value.', 'Build Valve_Word after the CASE: clear it to 0, then IF Step = 1 THEN Valve_Word.[Valve_Idx] := 1. Advance with Valve_Idx := Valve_Idx + 1; IF Valve_Idx > 7 THEN Valve_Idx := 0; Cycles := Cycles + 1; END_IF.'],
  solution: `// demand with hysteresis, only while the fan runs
IF NOT Enable THEN
  Demand := 0;
ELSIF DP_inH2O >= 4.0 THEN
  Demand := 1;
ELSIF DP_inH2O <= 2.5 THEN
  Demand := 0;
END_IF;

// fan stopped: abandon the sequence at once
IF NOT Enable THEN
  Step := 0;
END_IF;

// each timer runs only in its own step
Pulse_Tmr.PRE := 1000;
Pulse_Tmr.TimerEnable := Enable AND (Step = 1);
TONR(Pulse_Tmr);

Gap_Tmr.PRE := 4000;
Gap_Tmr.TimerEnable := Enable AND (Step = 2);
TONR(Gap_Tmr);

CASE Step OF
  0: // idle
    IF Demand THEN
      Step := 1;
    END_IF;

  1: // pulse row Valve_Idx
    IF Pulse_Tmr.DN THEN
      Valve_Idx := Valve_Idx + 1;
      IF Valve_Idx > 7 THEN
        Valve_Idx := 0;
        Cycles := Cycles + 1;
      END_IF;
      Step := 2;
    END_IF;

  2: // let the header recover
    IF Gap_Tmr.DN THEN
      IF Demand THEN
        Step := 1;
      ELSE
        Step := 0;
      END_IF;
    END_IF;
END_CASE;

// one solenoid at most
Valve_Word := 0;
IF Step = 1 THEN
  Valve_Word.[Valve_Idx] := 1;
END_IF;
Cleaning := Step <> 0;
`,
  // pulse lasts ~1.1 s and a full pulse + gap ~5.2 s (52 scans); checks sit mid-pulse or mid-gap,
  // and each demand episode is at most 3 pulses so a scan of drift per pulse stays well inside the margins
  tests: (() => { const ep = (n) => [[5, { DP_inH2O: 5.0 }], [52 * (n - 1) + 25, {}], [40, { DP_inH2O: 2.0 }]]; return [
    { name: 'Demand starts the rows in turn; low DP finishes the gap and stops', dt: 100, steps: [[5, { Enable: true, DP_inH2O: 1.0 }], [5, { DP_inH2O: 3.0 }], [5, { DP_inH2O: 4.5 }], [25, {}], [28, {}], [25, { DP_inH2O: 3.0 }], [27, {}], [30, { DP_inH2O: 2.0 }], [40, {}]] },
    { name: 'Resumes at the next row, wraps 7 to 0, fan stop mid-pulse', hidden: true, dt: 100, steps: [[5, { Enable: true, DP_inH2O: 1.0 }], ...ep(3), ...ep(3), ...ep(3), [5, { DP_inH2O: 5.0 }], [3, { Enable: false }], [5, { Enable: true }], [30, {}], [40, { DP_inH2O: 2.0 }]] },
    { name: 'Hysteresis edges; a started pulse always finishes', hidden: true, dt: 100, steps: [[5, { Enable: true, DP_inH2O: 3.9 }], [5, { DP_inH2O: 4.0 }], [25, { DP_inH2O: 2.6 }], [26, {}], [2, { DP_inH2O: 2.5 }], [20, {}], [40, {}], [5, { DP_inH2O: 3.5 }]] }]; })()
},
// ---------------- 2026-12-23 ----------------
{
  id: 'recipe-selector', title: 'Furnace recipe select from a selector switch', diff: 'Easy', topics: ['CASE', 'Interlocks', 'Data handling'],
  desc: `<p>A heat-treat furnace has a 3-position recipe selector on the operator panel. Each position closes its own contact: <code>Sel_1</code> (Harden), <code>Sel_2</code> (Temper), <code>Sel_3</code> (Anneal). Load the matching recipe into the furnace setpoints.</p>
<table><tr><th>Recipe_No</th><th>Recipe</th><th>Temp_SP (°C)</th><th>Soak_Min</th></tr>
<tr><td>1</td><td>Harden</td><td>850.0</td><td>30</td></tr>
<tr><td>2</td><td>Temper</td><td>200.0</td><td>120</td></tr>
<tr><td>3</td><td>Anneal</td><td>700.0</td><td>240</td></tr></table>
<ul>
<li><code>Sel_Num</code> is 1, 2 or 3 when <b>exactly one</b> contact is made, otherwise 0. <code>Sel_Fault</code> is on whenever <code>Sel_Num</code> is 0 (no contact, as when the knob is between positions, or two contacts at once from a bad switch or wiring).</li>
<li>When the furnace is <b>not</b> in a cycle (<code>Cycle_Active</code> off) and <code>Sel_Num</code> is valid, load it into <code>Recipe_No</code>, <code>Temp_SP</code> and <code>Soak_Min</code>.</li>
<li>During a cycle the recipe is <b>frozen</b>: moving the knob changes nothing. A fault also changes nothing: the last good recipe stays loaded, it is never cleared to 0.</li>
<li><code>Sel_Mismatch</code> warns the operator: on while <code>Cycle_Active</code> is on and the knob is on a valid position that differs from <code>Recipe_No</code>.</li>
<li>At power-up nothing is loaded: <code>Recipe_No</code> = 0, <code>Temp_SP</code> = 0.0, <code>Soak_Min</code> = 0.</li>
</ul>`,
  tags: [
    { name: 'Sel_1', type: 'BOOL', dir: 'in', d: 'Selector position 1, Harden' },
    { name: 'Sel_2', type: 'BOOL', dir: 'in', d: 'Selector position 2, Temper' },
    { name: 'Sel_3', type: 'BOOL', dir: 'in', d: 'Selector position 3, Anneal' },
    { name: 'Cycle_Active', type: 'BOOL', dir: 'in', d: 'Furnace cycle running' },
    { name: 'Recipe_No', type: 'DINT', dir: 'out', d: 'Loaded recipe (0 = none)' },
    { name: 'Temp_SP', type: 'REAL', dir: 'out', d: 'Furnace setpoint, °C' },
    { name: 'Soak_Min', type: 'DINT', dir: 'out', d: 'Soak time, minutes' },
    { name: 'Sel_Fault', type: 'BOOL', dir: 'out', d: 'No position or more than one' },
    { name: 'Sel_Mismatch', type: 'BOOL', dir: 'out', d: 'Knob moved during a cycle' },
    { name: 'Sel_Num', type: 'DINT', dir: 'int', d: 'Decoded knob position, 0 = invalid' }],
  starter: `// decode the knob: exactly one contact made\nIF Sel_1 AND NOT Sel_2 AND NOT Sel_3 THEN\n  Sel_Num := 1;\n// ...\nEND_IF;\n\n// load only when it is safe\n`,
  hints: ['Decode with IF / ELSIF and finish with ELSE Sel_Num := 0. Each branch checks that its own contact is made AND the other two are not, so two contacts at once falls through to the ELSE.', 'Put the whole load inside IF NOT Cycle_Active AND Sel_Num <> 0 THEN ... END_IF, with a CASE Recipe_No OF inside for the setpoints. Write no ELSE: when the IF is false nothing is written, so the last recipe is held.'],
  solution: `// decode the knob: exactly one contact made
IF Sel_1 AND NOT Sel_2 AND NOT Sel_3 THEN
  Sel_Num := 1;
ELSIF Sel_2 AND NOT Sel_1 AND NOT Sel_3 THEN
  Sel_Num := 2;
ELSIF Sel_3 AND NOT Sel_1 AND NOT Sel_2 THEN
  Sel_Num := 3;
ELSE
  Sel_Num := 0;
END_IF;
Sel_Fault := Sel_Num = 0;

// load only between cycles, and only a good selection
IF NOT Cycle_Active AND Sel_Num <> 0 THEN
  Recipe_No := Sel_Num;
  CASE Recipe_No OF
    1: Temp_SP := 850.0;
       Soak_Min := 30;
    2: Temp_SP := 200.0;
       Soak_Min := 120;
    3: Temp_SP := 700.0;
       Soak_Min := 240;
  END_CASE;
END_IF;

// knob moved to another recipe mid-cycle
Sel_Mismatch := Cycle_Active AND Sel_Num <> 0 AND Sel_Num <> Recipe_No;
`,
  tests: [
    { name: 'Nothing selected, then Temper, then Harden; cycle holds it', steps: [[2, {}], [2, { Sel_2: true }], [2, { Sel_2: false, Sel_1: true }], [2, { Cycle_Active: true }], [2, { Cycle_Active: false }]] },
    { name: 'Knob moved mid-cycle, between positions, two contacts; a fault never clears the recipe', hidden: true, steps: [[2, { Sel_1: true }], [2, { Cycle_Active: true }], [2, { Sel_1: false, Sel_3: true }], [2, { Sel_3: false }], [2, { Sel_1: true, Sel_3: true }], [2, { Cycle_Active: false }], [2, { Sel_1: false, Sel_3: false }], [2, { Sel_3: true }], [2, { Sel_2: true }]] },
    { name: 'Cycle started with no selection loads nothing', hidden: true, steps: [[2, { Cycle_Active: true }], [2, { Sel_2: true }], [2, { Cycle_Active: false }], [2, { Cycle_Active: true, Sel_2: false, Sel_1: true }], [2, { Sel_1: false, Sel_2: true }]] }]
},
{
  id: 'frozen-transmitter', title: 'Frozen transmitter (flatline) detection', diff: 'Medium', topics: ['Alarms', 'Timers', 'Analog'],
  desc: `<p>A live flow transmitter on a running pump skid always wiggles a little. A signal that sits perfectly still usually means a frozen transmitter, a plugged impulse line or a stale value from a dropped I/O module, and the control loop is flying blind. Detect it.</p>
<ul>
<li>Keep a reference value <code>Ref_PV</code>. While <code>Running</code> is on, the signal has <b>moved</b> when <code>PV</code> differs from <code>Ref_PV</code> by <b>more than 0.5</b> (either direction). On that scan set <code>Ref_PV := PV</code> and restart the timer from zero. A change of exactly 0.5 is not movement.</li>
<li>Compare against <code>Ref_PV</code>, <b>not</b> the previous scan. A slow, steady drift of a few hundredths per scan is a live signal, and it must reset the timer each time it has drifted more than 0.5 in total.</li>
<li>If the signal has not moved for <b>10 s</b> (<code>Frz_Tmr</code>) while running, latch <code>Frozen_Alarm</code> and add 1 to <code>Frozen_Count</code> (once per latch).</li>
<li>While <code>Running</code> is off, a still signal is normal: <code>Ref_PV</code> follows <code>PV</code>, the timer is held at zero and nothing new can alarm. A latched alarm is not cleared by stopping.</li>
<li><code>Ack_PB</code> clears <code>Frozen_Alarm</code>, but only when the timer is not done (the signal has moved, or the skid is stopped). Acknowledging a signal that is still frozen does nothing.</li>
</ul>
<p class="note">Scan time is 250 ms. <code>Frz_Tmr</code> is a TONR, 10000 ms. One way to restart it: work out a <code>Moved</code> bit first, then enable the timer with <code>Running AND NOT Moved</code>, so it is disabled (and cleared) for the scan the signal moves.</p>`,
  tags: [
    { name: 'PV', type: 'REAL', dir: 'in', d: 'Flow transmitter, %' },
    { name: 'Running', type: 'BOOL', dir: 'in', d: 'Pump running (flow expected)' },
    { name: 'Ack_PB', type: 'BOOL', dir: 'in', d: 'Operator acknowledge' },
    { name: 'Frozen_Alarm', type: 'BOOL', dir: 'out', d: 'Latched: no movement for 10 s' },
    { name: 'Frozen_Count', type: 'DINT', dir: 'out', d: 'Times the alarm latched' },
    { name: 'Ref_PV', type: 'REAL', dir: 'out', d: 'PV at the last movement' },
    { name: 'Diff', type: 'REAL', dir: 'int', d: '|PV − Ref_PV|' },
    { name: 'Moved', type: 'BOOL', dir: 'int', d: 'Signal moved this scan' },
    { name: 'Frz_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, 10000 ms' }],
  starter: `Moved := 0;\nIF NOT Running THEN\n  Ref_PV := PV;\nELSE\n  // has PV moved more than 0.5 from Ref_PV?\nEND_IF;\n\nFrz_Tmr.PRE := 10000;\nFrz_Tmr.TimerEnable := Running AND NOT Moved;\nTONR(Frz_Tmr);\n`,
  hints: ['Diff := ABS(PV - Ref_PV); then IF Diff > 0.5 THEN Moved := 1; Ref_PV := PV; END_IF. Ref_PV only changes when the signal has really moved, so small steps add up until they pass the band.', 'Put the acknowledge before the latch: IF Ack_PB AND NOT Frz_Tmr.DN THEN clear. Then IF Frz_Tmr.DN AND NOT Frozen_Alarm THEN latch and count, which can only be true for one scan per latch.'],
  solution: `// has the signal moved since the reference was taken?
Moved := 0;
IF NOT Running THEN
  Ref_PV := PV;
ELSE
  Diff := ABS(PV - Ref_PV);
  IF Diff > 0.5 THEN
    Moved := 1;
    Ref_PV := PV;
  END_IF;
END_IF;

// time how long it has sat still; a move clears the timer
Frz_Tmr.PRE := 10000;
Frz_Tmr.TimerEnable := Running AND NOT Moved;
TONR(Frz_Tmr);

// acknowledge only once the signal is alive again
IF Ack_PB AND NOT Frz_Tmr.DN THEN
  Frozen_Alarm := 0;
END_IF;

// latch and count once
IF Frz_Tmr.DN AND NOT Frozen_Alarm THEN
  Frozen_Alarm := 1;
  Frozen_Count := Frozen_Count + 1;
END_IF;
`,
  // 10 s = 40 scans; checks sit at least 8 scans from the alarm point
  tests: (() => {
    const ramp = (from, step, n, scans) => Array.from({ length: n }, (_, k) => [scans, { PV: from + step * (k + 1) }]);
    return [
    { name: 'Live signal, then it freezes; ack refused until it moves', dt: 250, steps: [[2, { PV: 50.0 }], [4, { Running: true }], [4, { PV: 51.0 }], [4, { PV: 50.0 }], [4, { PV: 51.0 }], [20, {}], [28, {}], [3, { Ack_PB: true }], [3, { Ack_PB: false }], [4, { PV: 52.0 }], [3, { Ack_PB: true }], [3, { Ack_PB: false }], [20, {}]] },
    { name: 'Slow drift is alive; a wiggle of exactly 0.5 is frozen', hidden: true, dt: 250, steps: [[2, { PV: 40.0 }], [2, { Running: true }], ...ramp(40.0, 0.25, 20, 3), [2, {}], ...ramp(45.0, -0.25, 16, 3), [2, {}], [3, { PV: 60.0 }], [6, { PV: 60.5 }], [6, { PV: 60.0 }], [6, { PV: 60.5 }], [6, { PV: 60.0 }], [7, { PV: 60.5 }], [14, { PV: 60.0 }], [4, { PV: 60.25 }], [3, { Ack_PB: true }], [3, { Ack_PB: false, PV: 61.0 }], [3, { Ack_PB: true }], [3, { Ack_PB: false }]] },
    { name: 'Stopped skid never alarms; stop keeps a latch; restart times from zero', hidden: true, dt: 250, steps: [[60, { PV: 30.0 }], [4, { PV: 30.0, Running: true }], [26, {}], [4, { Running: false }], [26, { Running: true }], [22, {}], [4, { Running: false }], [3, { Ack_PB: true }], [3, { Ack_PB: false, Running: true }], [30, {}], [15, {}], [3, { PV: 20.0 }], [50, {}], [3, { Ack_PB: true }], [3, { Ack_PB: false }]] }];
  })()
},
{
  id: 'palletizer-pattern', title: 'Palletizer case placement (layer pattern)', diff: 'Medium', topics: ['Motion', 'Math', 'Counters'],
  desc: `<p>A robot palletizer stacks cases 3 across and 2 deep, 6 cases per layer and 5 layers per pallet (30 cases). The robot asks the PLC where to put the <b>next</b> case. Count the cases and work out its place coordinates.</p>
<ul>
<li><code>Case_Count</code> is the number of cases on the pallet. Add 1 on each <b>rising edge</b> of <code>Place_Done</code> (a held signal counts once), but never past 30. <code>Pallet_Removed</code> sets it back to 0 and wins if both are on in the same scan.</li>
<li>The next case is case number <code>Case_Count</code>, counting from 0. Its position in the layer is <code>Pos</code> = <code>Case_Count</code> MOD 6, and <code>Layer</code> (1–5) is the layer it goes on. In the layer, <code>Col</code> = <code>Pos</code> MOD 3 and <code>Row</code> = 0 for <code>Pos</code> 0–2, 1 for <code>Pos</code> 3–5.</li>
<li>Even layers (2 and 4) are <b>mirrored</b> across the pallet so the stack interlocks: on those layers use <code>Col</code> := 2 − <code>Col</code>.</li>
<li>Coordinates are case centres in mm from the pallet corner: <code>X_mm</code> = <code>Col</code> × 400 + 200, <code>Y_mm</code> = <code>Row</code> × 300 + 150, and <code>Z_mm</code> = <code>Layer</code> × 250 (the top of the case being placed).</li>
<li>When <code>Case_Count</code> reaches 30, <code>Pallet_Full</code> turns on and <code>Layer</code>, <code>X_mm</code>, <code>Y_mm</code> and <code>Z_mm</code> are all 0, so the robot has nowhere to go.</li>
</ul>
<p class="note">Everything is DINT. You can avoid any question about how integer division rounds by subtracting the remainder first: (<code>Case_Count</code> − <code>Pos</code>) / 6 always divides exactly.</p>`,
  tags: [
    { name: 'Place_Done', type: 'BOOL', dir: 'in', d: 'Robot finished placing a case' },
    { name: 'Pallet_Removed', type: 'BOOL', dir: 'in', d: 'Full pallet taken away' },
    { name: 'Case_Count', type: 'DINT', dir: 'out', d: 'Cases on the pallet, 0–30' },
    { name: 'Layer', type: 'DINT', dir: 'out', d: 'Layer of the next case, 1–5 (0 = full)' },
    { name: 'X_mm', type: 'DINT', dir: 'out', d: 'Next case centre, X' },
    { name: 'Y_mm', type: 'DINT', dir: 'out', d: 'Next case centre, Y' },
    { name: 'Z_mm', type: 'DINT', dir: 'out', d: 'Next case top, Z' },
    { name: 'Pallet_Full', type: 'BOOL', dir: 'out', d: '30 cases placed' },
    { name: 'Pos', type: 'DINT', dir: 'int', d: 'Position in the layer, 0–5' },
    { name: 'Row', type: 'DINT', dir: 'int', d: '0 or 1' },
    { name: 'Col', type: 'DINT', dir: 'int', d: '0–2, after mirroring' },
    { name: 'Place_Prev', type: 'BOOL', dir: 'int', d: 'Place_Done last scan' }],
  starter: `// count each placed case once\nIF Place_Done AND NOT Place_Prev THEN\n  // ...\nEND_IF;\nPlace_Prev := Place_Done;\n\n// where does the next case go?\nPos := Case_Count MOD 6;\n`,
  hints: ['Layer := (Case_Count - Pos) / 6 + 1 gives layer 1 for cases 0–5, layer 2 for cases 6–11 and so on. Row works the same way inside the layer: Row := (Pos - Col) / 3.', 'Test for an even layer with Layer MOD 2 = 0. Put the reset after the count so it wins, and check Case_Count < 30 in the count so a stray Place_Done on a full pallet is ignored.'],
  solution: `// count each placed case once, never past a full pallet
IF Place_Done AND NOT Place_Prev AND Case_Count < 30 THEN
  Case_Count := Case_Count + 1;
END_IF;
Place_Prev := Place_Done;

// a new pallet starts at zero
IF Pallet_Removed THEN
  Case_Count := 0;
END_IF;

Pallet_Full := Case_Count >= 30;

IF Pallet_Full THEN
  Layer := 0;
  X_mm := 0;
  Y_mm := 0;
  Z_mm := 0;
ELSE
  // split the case number into layer, row and column
  Pos := Case_Count MOD 6;
  Layer := (Case_Count - Pos) / 6 + 1;
  Col := Pos MOD 3;
  Row := (Pos - Col) / 3;

  // even layers are mirrored so the stack interlocks
  IF Layer MOD 2 = 0 THEN
    Col := 2 - Col;
  END_IF;

  X_mm := Col * 400 + 200;
  Y_mm := Row * 300 + 150;
  Z_mm := Layer * 250;
END_IF;
`,
  tests: (() => {
    const P = [[1, { Place_Done: true }], [1, { Place_Done: false }]];
    const many = n => Array.from({ length: n }, () => P).flat();
    return [
    { name: 'First layer, then the mirrored second layer', steps: [[1, {}], ...many(8)] },
    { name: 'Held signal counts once; full pallet ignores extra places; removal resets', hidden: true, steps: [[5, { Place_Done: true }], [1, { Place_Done: false }], [6, { Place_Done: true }], [1, { Place_Done: false }], [2, { Pallet_Removed: true }], [1, { Pallet_Removed: false }], ...many(17), ...many(13), ...many(3), [1, { Place_Done: true, Pallet_Removed: true }], [1, { Place_Done: false, Pallet_Removed: false }], ...many(2)] },
    { name: 'Layers 3 and 4 alternate too', hidden: true, steps: [...many(19)] }];
  })()
},
{
  id: 'floating-actuator', title: 'Floating (3-point) actuator control with deadband', diff: 'Hard', topics: ['Process control', 'CASE', 'Timers'],
  desc: `<p>A furnace combustion air damper has a floating actuator: an open relay, a close relay, and end limit switches but no position feedback. Steer the process value to the setpoint by pulsing it, the way a floating controller does.</p>
<ul>
<li><b>Step 0, evaluate</b> (only while <code>Enable</code> is on): <code>Err</code> := <code>SP</code> − <code>PV</code>. If <code>Err</code> &gt; 1.0 and the damper is not fully open (<code>Open_LS</code> off), go to step 1. If <code>Err</code> &lt; −1.0 and it is not fully closed (<code>Closed_LS</code> off), go to step 2. An error of exactly ±1.0 is inside the deadband: do nothing.</li>
<li>When a pulse starts, add 1 to <code>Pulse_Count</code> and set its length <code>Pulse_ms</code> to |<code>Err</code>| × 100 ms, clamped to <b>250–2000 ms</b>. A pulse runs its full length even if <code>PV</code> changes during it.</li>
<li><b>Step 1, opening</b>: <code>Open_Out</code> on. <b>Step 2, closing</b>: <code>Close_Out</code> on. Time the pulse with <code>Pulse_Tmr</code>. Go to step 3 when it is done, or straight away when the limit switch in that direction makes.</li>
<li><b>Step 3, wait</b>: both outputs off for <b>3 s</b> (<code>Wait_Tmr</code>) so the process can respond, then back to step 0. Without the wait the controller keeps pushing before it can see the result and hunts.</li>
<li><code>Enable</code> off: back to step 0 at once with both outputs off.</li>
</ul>
<p class="note">Scan time is 100 ms. <code>Pulse_Tmr</code> and <code>Wait_Tmr</code> are TONR timers. Set <code>Pulse_Tmr.PRE</code> from <code>Pulse_ms</code> every scan, and enable each timer only in its own steps so it is at zero when its step begins. Assigning a REAL to a DINT rounds it.</p>`,
  tags: [
    { name: 'Enable', type: 'BOOL', dir: 'in', d: 'Controller in auto' },
    { name: 'SP', type: 'REAL', dir: 'in', d: 'Setpoint' },
    { name: 'PV', type: 'REAL', dir: 'in', d: 'Process value' },
    { name: 'Open_LS', type: 'BOOL', dir: 'in', d: 'Damper fully open' },
    { name: 'Closed_LS', type: 'BOOL', dir: 'in', d: 'Damper fully closed' },
    { name: 'Open_Out', type: 'BOOL', dir: 'out', d: 'Drive open relay' },
    { name: 'Close_Out', type: 'BOOL', dir: 'out', d: 'Drive close relay' },
    { name: 'Step', type: 'DINT', dir: 'out', d: '0 evaluate, 1 open, 2 close, 3 wait' },
    { name: 'Pulse_ms', type: 'DINT', dir: 'out', d: 'Length of the last pulse' },
    { name: 'Pulse_Count', type: 'DINT', dir: 'out', d: 'Pulses started (actuator wear)' },
    { name: 'Err', type: 'REAL', dir: 'int', d: 'SP − PV' },
    { name: 'Pulse_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, PRE = Pulse_ms' },
    { name: 'Wait_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, 3000 ms' }],
  starter: `IF NOT Enable THEN\n  Step := 0;\nEND_IF;\n\nPulse_Tmr.PRE := Pulse_ms;\nPulse_Tmr.TimerEnable := (Step = 1) OR (Step = 2);\nTONR(Pulse_Tmr);\n\nCASE Step OF\n  0: // evaluate\n  1: // opening\n  2: // closing\n  3: // wait\nEND_CASE;\n`,
  hints: ['In step 0, pick the direction first, then IF Step <> 0 THEN work out Pulse_ms := ABS(Err) * 100.0, clamp it with two IFs, and count the pulse. Pulse_ms is only written when a pulse starts, so a PV change mid-pulse can\'t touch it.', 'Write the outputs after the CASE from Step alone: Open_Out := Step = 1; Close_Out := Step = 2. Then they can never both be on, and an Enable drop clears them on the same scan.'],
  solution: `IF NOT Enable THEN
  Step := 0;
END_IF;

// each timer runs only in its own steps, so it starts from zero
Pulse_Tmr.PRE := Pulse_ms;
Pulse_Tmr.TimerEnable := (Step = 1) OR (Step = 2);
TONR(Pulse_Tmr);

Wait_Tmr.PRE := 3000;
Wait_Tmr.TimerEnable := Step = 3;
TONR(Wait_Tmr);

CASE Step OF
  0: // evaluate: outside the deadband and not at the end stop?
    IF Enable THEN
      Err := SP - PV;
      IF Err > 1.0 AND NOT Open_LS THEN
        Step := 1;
      ELSIF Err < -1.0 AND NOT Closed_LS THEN
        Step := 2;
      END_IF;
      // a new pulse: length in proportion to the error, clamped
      IF Step <> 0 THEN
        Pulse_ms := ABS(Err) * 100.0;
        IF Pulse_ms < 250 THEN
          Pulse_ms := 250;
        END_IF;
        IF Pulse_ms > 2000 THEN
          Pulse_ms := 2000;
        END_IF;
        Pulse_Count := Pulse_Count + 1;
      END_IF;
    END_IF;

  1: // opening
    IF Open_LS OR Pulse_Tmr.DN THEN
      Step := 3;
    END_IF;

  2: // closing
    IF Closed_LS OR Pulse_Tmr.DN THEN
      Step := 3;
    END_IF;

  3: // let the process respond
    IF Wait_Tmr.DN THEN
      Step := 0;
    END_IF;
END_CASE;

Open_Out := Step = 1;
Close_Out := Step = 2;
`,
  // every checkpoint is at least 3 scans from a step change
  tests: [
    { name: 'Open pulse, wait, deadband, then a close pulse', dt: 100, steps: [[2, { SP: 50.0, PV: 50.0 }], [5, { Enable: true, PV: 42.0 }], [8, {}], [20, { PV: 49.5 }], [15, {}], [4, { PV: 60.0 }], [4, {}], [8, {}], [20, {}]] },
    { name: 'Minimum and maximum pulse; a PV change mid-pulse does not cut it short', hidden: true, dt: 100, steps: [[5, { Enable: true, SP: 50.0, PV: 49.0 }], [9, { PV: 48.5 }], [5, { PV: 50.0 }], [30, {}], [4, { PV: 10.0 }], [5, { PV: 50.0 }], [8, {}], [10, {}]] },
    { name: 'Limit switches block and end pulses; the wait stops hunting; Enable off', hidden: true, dt: 100, steps: [[2, { Enable: true, SP: 50.0, PV: 40.0, Open_LS: true }], [5, {}], [5, { Open_LS: false }], [3, {}], [4, { Open_LS: true }], [10, { Open_LS: false }], [15, {}], [8, {}], [3, { Enable: false }], [4, { Enable: true }], [5, { Enable: false }], [5, { Enable: true, PV: 60.0, Closed_LS: true }], [5, { Closed_LS: false }]] }]
},
{
  id: 'estop-reset-on-release', title: 'E-stop circuit reset on release (safety relay style)', diff: 'Easy', topics: ['Interlocks', 'Edge detection', 'Latching'],
  desc: `<p>A conveyor's master control relay drops whenever an e-stop or the guard door opens. Like a real safety relay, it must <b>not</b> come back on by itself when the e-stop is pulled out again: the operator has to press and <b>release</b> <code>Reset_PB</code>. Resetting on the release means a button that is stuck, or taped down, can never reset the line.</p>
<ul>
<li><code>Chain_OK</code> is TRUE when <code>Estop_1_OK</code>, <code>Estop_2_OK</code> and <code>Guard_OK</code> are all TRUE (the devices are normally closed, so TRUE means healthy).</li>
<li>Whenever <code>Chain_OK</code> is FALSE, <code>Safety_OK</code> turns off at once.</li>
<li><code>Safety_OK</code> turns on only on the <b>falling edge</b> of <code>Reset_PB</code> (it was pressed last scan and is released now), and only if <code>Chain_OK</code> is TRUE on that scan. Pressing or holding the button does nothing.</li>
<li><code>Safety_OK</code> starts off at power-up, so the line always needs a reset first.</li>
<li><code>Reset_Lamp</code> is on when the chain is healthy but <code>Safety_OK</code> is off: "ready, press reset".</li>
<li><code>Trip_Count</code> goes up by 1 each time <code>Safety_OK</code> is turned off by the chain. An e-stop pressed while it is already off is not a new trip.</li>
</ul>`,
  tags: [
    { name: 'Estop_1_OK', type: 'BOOL', dir: 'in', d: 'E-stop 1 healthy (NC)' },
    { name: 'Estop_2_OK', type: 'BOOL', dir: 'in', d: 'E-stop 2 healthy (NC)' },
    { name: 'Guard_OK', type: 'BOOL', dir: 'in', d: 'Guard door closed' },
    { name: 'Reset_PB', type: 'BOOL', dir: 'in', d: 'Reset push button' },
    { name: 'Chain_OK', type: 'BOOL', dir: 'out', d: 'All devices healthy' },
    { name: 'Safety_OK', type: 'BOOL', dir: 'out', d: 'Master control relay' },
    { name: 'Reset_Lamp', type: 'BOOL', dir: 'out', d: 'Ready to reset' },
    { name: 'Trip_Count', type: 'DINT', dir: 'out', d: 'Trips since power-up' },
    { name: 'Reset_Prev', type: 'BOOL', dir: 'int', d: 'Reset_PB last scan' },
    { name: 'Reset_Fall', type: 'BOOL', dir: 'int', d: 'Released this scan' }],
  starter: `Reset_Fall := Reset_Prev AND NOT Reset_PB;\nReset_Prev := Reset_PB;\n\nChain_OK := Estop_1_OK AND Estop_2_OK AND Guard_OK;\n\n// latch Safety_OK here\n`,
  hints: ['Safety_OK := Chain_OK is the bug this problem is about: it restarts the conveyor the moment an e-stop is pulled out. Use IF NOT Chain_OK THEN clear it, ELSIF Reset_Fall THEN set it, and no ELSE, so it holds.', 'Count the trip inside the NOT Chain_OK branch, but only IF Safety_OK is still TRUE, before you clear it.'],
  solution: `// falling edge: pressed last scan, released now
Reset_Fall := Reset_Prev AND NOT Reset_PB;
Reset_Prev := Reset_PB;

Chain_OK := Estop_1_OK AND Estop_2_OK AND Guard_OK;

IF NOT Chain_OK THEN
  // a trip only counts if the relay was on
  IF Safety_OK THEN
    Trip_Count := Trip_Count + 1;
  END_IF;
  Safety_OK := 0;
ELSIF Reset_Fall THEN
  Safety_OK := 1;
END_IF;

Reset_Lamp := Chain_OK AND NOT Safety_OK;
`,
  tests: [
    { name: 'Power-up, reset, e-stop, reset again', steps: [[1, { Estop_1_OK: true, Estop_2_OK: true, Guard_OK: true }], [1, { Reset_PB: true }], [1, { Reset_PB: false }], [2, { Estop_1_OK: false }], [2, { Estop_1_OK: true }], [1, { Reset_PB: true }], [1, { Reset_PB: false }]] },
    { name: 'Reset only on release, and only with the chain healthy at that moment', hidden: true, steps: [[1, { Estop_1_OK: true, Estop_2_OK: true, Guard_OK: true }], [1, { Reset_PB: true }], [1, { Reset_PB: false }], [1, { Guard_OK: false }], [1, { Reset_PB: true }], [1, { Reset_PB: false }], [2, { Guard_OK: true }], [1, { Reset_PB: true }], [3, { Estop_2_OK: false }], [3, { Estop_2_OK: true }], [1, { Reset_PB: false }], [2, { Estop_1_OK: false, Estop_2_OK: false }], [1, { Estop_1_OK: true }], [1, { Estop_2_OK: true }]] },
    { name: 'A held reset button does nothing until it is released', hidden: true, steps: [[1, { Reset_PB: true }], [1, { Estop_1_OK: true, Estop_2_OK: true, Guard_OK: true }], [5, {}], [1, { Reset_PB: false }], [2, {}]] }]
},
{
  id: 'downtime-by-reason', title: 'Downtime by reason code and availability', diff: 'Medium', topics: ['Production tracking', 'Arrays', 'Edge detection'],
  desc: `<p>The plant manager wants to know <b>why</b> the line stops. While <code>Line_Running</code> is FALSE, the line is down, and the operator picks a reason on the HMI: <code>Reason_Code</code> 1 = material, 2 = mechanical, 3 = electrical, 4 = changeover, 5 = quality. Any other value (0 before the operator has picked one, or junk from the HMI) counts as <b>unassigned</b>, bucket 0.</p>
<ul>
<li>Each scan, add <code>Scan_Time_ms</code> to <code>Run_ms</code> while running, or to <code>Down_ms[Bucket]</code> and to <code>Total_Down_ms</code> while down. The reason is read every scan, so if the operator changes it during a stop, the rest of that stop goes to the new reason.</li>
<li><code>Down_Sec[Bucket]</code> = <code>Down_ms[Bucket]</code> / 1000 in whole seconds (truncated), updated as that bucket grows.</li>
<li>On each TRUE→FALSE of <code>Line_Running</code>, add 1 to <code>Stop_Count[Bucket]</code>, using the reason on that scan. A long stop is one stop.</li>
<li><code>Avail_Pct</code> = <code>Run_ms</code> × 100 / (<code>Run_ms</code> + <code>Total_Down_ms</code>), as a REAL, worked out every scan. Use 0.0 when both are zero.</li>
<li><code>Shift_Reset</code> clears every array element, <code>Run_ms</code> and <code>Total_Down_ms</code>, and nothing accumulates on that scan.</li>
</ul>
<p class="note">Index an array with a value that came from an HMI and is out of range, and a real controller takes a major fault (Type 4, Code 83) and stops the whole line. Check the code before you use it as a subscript.</p>`,
  tags: [
    { name: 'Line_Running', type: 'BOOL', dir: 'in', d: 'Line in production' },
    { name: 'Reason_Code', type: 'DINT', dir: 'in', d: 'From the HMI, 1..5' },
    { name: 'Scan_Time_ms', type: 'DINT', dir: 'in', d: 'Task period' },
    { name: 'Shift_Reset', type: 'BOOL', dir: 'in', d: 'Start of shift' },
    { name: 'Down_Sec', type: 'DINT', dim: 6, dir: 'out', d: 'ARRAY[0..5], whole seconds per reason' },
    { name: 'Stop_Count', type: 'DINT', dim: 6, dir: 'out', d: 'ARRAY[0..5], stops per reason' },
    { name: 'Avail_Pct', type: 'REAL', dir: 'out', d: 'Availability %' },
    { name: 'Down_ms', type: 'DINT', dim: 6, dir: 'int', d: 'ARRAY[0..5], ms per reason' },
    { name: 'Run_ms', type: 'DINT', dir: 'int', d: '' },
    { name: 'Total_Down_ms', type: 'DINT', dir: 'int', d: '' },
    { name: 'Bucket', type: 'DINT', dir: 'int', d: 'Checked reason, 0..5' },
    { name: 'Run_Prev', type: 'BOOL', dir: 'int', d: 'Line_Running last scan' },
    { name: 'i', type: 'DINT', dir: 'int', d: 'Loop index' }],
  starter: `// 1. pick Bucket: Reason_Code if it is 1..5, else 0\n\nIF Shift_Reset THEN\n  // 2. clear everything\nELSIF Line_Running THEN\n  // 3. running\nELSE\n  // 4. down: time and stops go in Bucket\nEND_IF;\nRun_Prev := Line_Running;\n`,
  hints: ['IF Reason_Code >= 1 AND Reason_Code <= 5 THEN Bucket := Reason_Code; ELSE Bucket := 0; END_IF; Then only ever index with Bucket, never with Reason_Code.', 'In the down branch, Run_Prev is still last scan\'s value, so IF Run_Prev THEN is the falling edge. Multiply by 100.0 (a REAL) before you divide, or DINT division gives 0 for anything under 100 %.'],
  solution: `// check the HMI value before it goes anywhere near a subscript
IF Reason_Code >= 1 AND Reason_Code <= 5 THEN
  Bucket := Reason_Code;
ELSE
  Bucket := 0;
END_IF;

IF Shift_Reset THEN
  FOR i := 0 TO 5 DO
    Down_ms[i] := 0;
    Down_Sec[i] := 0;
    Stop_Count[i] := 0;
  END_FOR;
  Run_ms := 0;
  Total_Down_ms := 0;
ELSIF Line_Running THEN
  Run_ms := Run_ms + Scan_Time_ms;
ELSE
  Down_ms[Bucket] := Down_ms[Bucket] + Scan_Time_ms;
  Down_Sec[Bucket] := Down_ms[Bucket] / 1000;
  Total_Down_ms := Total_Down_ms + Scan_Time_ms;
  // Run_Prev is still last scan's state: this is the falling edge
  IF Run_Prev THEN
    Stop_Count[Bucket] := Stop_Count[Bucket] + 1;
  END_IF;
END_IF;
Run_Prev := Line_Running;

IF Run_ms + Total_Down_ms > 0 THEN
  Avail_Pct := Run_ms * 100.0 / (Run_ms + Total_Down_ms);
ELSE
  Avail_Pct := 0.0;
END_IF;
`,
  tests: [
    { name: 'Two stops, one reclassified mid-stop', dt: 250, steps: [[2, { Scan_Time_ms: 250, Line_Running: true }], [8, { Line_Running: false, Reason_Code: 2 }], [8, { Line_Running: true }], [6, { Line_Running: false, Reason_Code: 0 }], [2, { Reason_Code: 4 }], [4, {}], [4, { Line_Running: true }]] },
    { name: 'Out-of-range codes go to bucket 0; a long stop counts once', hidden: true, dt: 250, steps: [[4, { Scan_Time_ms: 250, Line_Running: true }], [4, { Line_Running: false, Reason_Code: 9 }], [4, { Reason_Code: -1 }], [4, { Reason_Code: 5 }], [3, { Reason_Code: 6, Line_Running: true }], [12, { Line_Running: false }], [2, { Reason_Code: 32767 }]] },
    { name: 'Shift reset, then long scans truncate to whole seconds', hidden: true, steps: [[3, { Scan_Time_ms: 400, Line_Running: true }], [3, { Line_Running: false, Reason_Code: 3 }], [1, { Shift_Reset: true }], [1, { Shift_Reset: false }], [1, { Scan_Time_ms: 1500 }], [1, {}], [4, { Line_Running: true }]] }]
},
// ---------------- 2026-12-26 ----------------
{
  id: 'tank-level-alarms', title: 'Tank level HH / H / L / LL alarms with deadband', diff: 'Easy', topics: ['Alarms', 'Hysteresis', 'Bit manipulation'],
  desc: `<p>A quench oil tank has one level transmitter, <code>Level_Pct</code> (0–100 %). Build the four standard level alarms, each with its own <b>3 % deadband</b> so an alarm does not chatter when the oil surface ripples right at a limit.</p>
<table class="tt"><tr><th>Alarm</th><th>On when</th><th>Off when</th></tr>
<tr><td><code>HH_Alarm</code></td><td>level &gt;= 90.0</td><td>level &lt; 87.0</td></tr>
<tr><td><code>H_Alarm</code></td><td>level &gt;= 80.0</td><td>level &lt; 77.0</td></tr>
<tr><td><code>L_Alarm</code></td><td>level &lt;= 20.0</td><td>level &gt; 23.0</td></tr>
<tr><td><code>LL_Alarm</code></td><td>level &lt;= 10.0</td><td>level &gt; 13.0</td></tr></table>
<ul>
<li>Between its on and off limits, each alarm keeps whatever state it already had. All four start off at power-up.</li>
<li><code>Fill_Permit</code> (the inlet valve may open) is TRUE unless <code>HH_Alarm</code> is on. <code>Pump_Permit</code> (the circulation pump may run) is TRUE unless <code>LL_Alarm</code> is on, so the pump never runs dry.</li>
<li><code>Alarm_Word</code> goes to SCADA: bit 0 = HH, bit 1 = H, bit 2 = L, bit 3 = LL, every other bit 0. Example: H and HH on gives 3.</li>
</ul>`,
  tags: [
    { name: 'Level_Pct', type: 'REAL', dir: 'in', d: 'Tank level, 0–100 %' },
    { name: 'HH_Alarm', type: 'BOOL', dir: 'out', d: 'High-high' },
    { name: 'H_Alarm', type: 'BOOL', dir: 'out', d: 'High' },
    { name: 'L_Alarm', type: 'BOOL', dir: 'out', d: 'Low' },
    { name: 'LL_Alarm', type: 'BOOL', dir: 'out', d: 'Low-low' },
    { name: 'Fill_Permit', type: 'BOOL', dir: 'out', d: 'Inlet valve may open' },
    { name: 'Pump_Permit', type: 'BOOL', dir: 'out', d: 'Pump may run' },
    { name: 'Alarm_Word', type: 'DINT', dir: 'out', d: 'Bits 0..3 = HH, H, L, LL' }],
  starter: `IF Level_Pct >= 90.0 THEN\n  HH_Alarm := 1;\nEND_IF;\n\n// H, L and LL the same way, each with its own off limit\n`,
  hints: ['Each alarm is IF (on limit) THEN set ELSIF (off limit) THEN clear END_IF, with no ELSE. Writing HH_Alarm := Level_Pct >= 90.0 has no deadband at all.', 'Low alarms are the mirror image: on at <= the limit, off at > the limit plus 3. Build Alarm_Word by clearing it to 0, then writing Alarm_Word.0 … Alarm_Word.3.'],
  solution: `// high alarms: on at the limit, off 3 % below it
IF Level_Pct >= 90.0 THEN
  HH_Alarm := 1;
ELSIF Level_Pct < 87.0 THEN
  HH_Alarm := 0;
END_IF;

IF Level_Pct >= 80.0 THEN
  H_Alarm := 1;
ELSIF Level_Pct < 77.0 THEN
  H_Alarm := 0;
END_IF;

// low alarms: on at the limit, off 3 % above it
IF Level_Pct <= 20.0 THEN
  L_Alarm := 1;
ELSIF Level_Pct > 23.0 THEN
  L_Alarm := 0;
END_IF;

IF Level_Pct <= 10.0 THEN
  LL_Alarm := 1;
ELSIF Level_Pct > 13.0 THEN
  LL_Alarm := 0;
END_IF;

Fill_Permit := NOT HH_Alarm;
Pump_Permit := NOT LL_Alarm;

// status word for SCADA, rebuilt every scan
Alarm_Word := 0;
Alarm_Word.0 := HH_Alarm;
Alarm_Word.1 := H_Alarm;
Alarm_Word.2 := L_Alarm;
Alarm_Word.3 := LL_Alarm;
`,
  tests: [
    { name: 'Fill to HH, then drain to LL', steps: [[2, { Level_Pct: 50.0 }], [2, { Level_Pct: 82.0 }], [2, { Level_Pct: 92.0 }], [2, { Level_Pct: 85.0 }], [2, { Level_Pct: 50.0 }], [2, { Level_Pct: 15.0 }], [2, { Level_Pct: 8.0 }], [2, { Level_Pct: 30.0 }]] },
    { name: 'Inside the deadband the alarms hold', hidden: true, steps: [[2, { Level_Pct: 95.0 }], [2, { Level_Pct: 88.5 }], [2, { Level_Pct: 89.5 }], [2, { Level_Pct: 78.0 }], [2, { Level_Pct: 76.5 }], [2, { Level_Pct: 79.5 }], [2, { Level_Pct: 5.0 }], [2, { Level_Pct: 12.0 }], [2, { Level_Pct: 22.0 }], [2, { Level_Pct: 23.5 }]] },
    { name: 'Exact limits: on at the limit, off only past the deadband', hidden: true, steps: [[2, { Level_Pct: 90.0 }], [2, { Level_Pct: 87.0 }], [2, { Level_Pct: 86.75 }], [2, { Level_Pct: 77.0 }], [2, { Level_Pct: 76.75 }], [2, { Level_Pct: 20.0 }], [2, { Level_Pct: 10.0 }], [2, { Level_Pct: 13.0 }], [2, { Level_Pct: 13.25 }], [2, { Level_Pct: 23.0 }], [2, { Level_Pct: 23.25 }]] }]
},
{
  id: 'booster-assist-staging', title: 'Booster pump duty / assist staging on header pressure', diff: 'Medium', topics: ['Timers', 'Sequencing', 'Interlocks'],
  desc: `<p>A cooling-water skid has a duty pump and an assist pump feeding one header. The duty pump runs whenever the skid is on. The assist pump is brought in when the duty pump can't hold pressure, and taken out when it is no longer needed. Delays on both stop it cycling on pressure swings.</p>
<ul>
<li><code>Duty_Run</code> = <code>System_On</code> AND NOT <code>Duty_Fault</code>.</li>
<li><b>Assist start:</b> <code>Header_PSI</code> <b>below 50.0</b> without a break for <b>3 s</b> (use <code>Start_Tmr</code>). If the pressure comes back to 50.0 or more, even for one scan, the 3 s starts again from zero next time.</li>
<li><b>Backup:</b> while <code>Duty_Fault</code> is TRUE (and <code>System_On</code>), the assist pump starts <b>at once</b>, with no delay, and it is not allowed to stop.</li>
<li><b>Assist stop:</b> <code>Header_PSI</code> <b>above 65.0</b> without a break for <b>5 s</b> while the assist runs (use <code>Stop_Tmr</code>), and <code>Duty_Fault</code> FALSE. Between 50 and 65 the assist keeps doing what it was doing. The stop timer keeps timing during a duty fault, so if the pressure has already been high for 5 s when the fault clears, the assist stops on that scan.</li>
<li><code>System_On</code> FALSE stops both pumps at once and resets everything. The assist does not restart by itself when the skid comes back on: it needs a new start condition.</li>
<li><code>Assist_Starts</code> adds 1 each time <code>Assist_Run</code> turns on.</li>
</ul>
<p class="note">Scan time is 250 ms.</p>`,
  tags: [
    { name: 'System_On', type: 'BOOL', dir: 'in', d: 'Skid enabled' },
    { name: 'Header_PSI', type: 'REAL', dir: 'in', d: 'Header pressure' },
    { name: 'Duty_Fault', type: 'BOOL', dir: 'in', d: 'Duty pump tripped' },
    { name: 'Duty_Run', type: 'BOOL', dir: 'out', d: 'Duty pump starter' },
    { name: 'Assist_Run', type: 'BOOL', dir: 'out', d: 'Assist pump starter' },
    { name: 'Assist_Starts', type: 'DINT', dir: 'out', d: 'Assist starts since power-up' },
    { name: 'Start_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, 3 s low pressure' },
    { name: 'Stop_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, 5 s high pressure' }],
  starter: `Duty_Run := System_On AND NOT Duty_Fault;\n\nStart_Tmr.PRE := 3000;\nStop_Tmr.PRE := 5000;\n`,
  hints: ['Give each TONR an enable that is the whole condition: Start_Tmr while System_On, the pressure is below 50.0 and the assist is off; Stop_Tmr while the assist runs and the pressure is above 65.0. A TONR resets the moment its enable drops, which is exactly the "without a break" rule.', 'Then one IF: NOT System_On clears the assist; ELSIF NOT Assist_Run checks a start (Duty_Fault OR Start_Tmr.DN) and counts it; ELSIF Stop_Tmr.DN AND NOT Duty_Fault stops it.'],
  solution: `Duty_Run := System_On AND NOT Duty_Fault;

// low pressure, unbroken, while the assist is off
Start_Tmr.PRE := 3000;
Start_Tmr.TimerEnable := System_On AND Header_PSI < 50.0 AND NOT Assist_Run;
TONR(Start_Tmr);

// high pressure, unbroken, while the assist runs
Stop_Tmr.PRE := 5000;
Stop_Tmr.TimerEnable := Assist_Run AND Header_PSI > 65.0;
TONR(Stop_Tmr);

IF NOT System_On THEN
  Assist_Run := 0;
ELSIF NOT Assist_Run THEN
  // a duty trip brings the assist in with no delay
  IF Duty_Fault OR Start_Tmr.DN THEN
    Assist_Run := 1;
    Assist_Starts := Assist_Starts + 1;
  END_IF;
ELSIF Stop_Tmr.DN AND NOT Duty_Fault THEN
  Assist_Run := 0;
END_IF;
`,
  // checkpoints are at least 3 scans (0.75 s) from every timer transition
  tests: [
    { name: 'Pressure sags, assist comes in, then drops out', dt: 250, steps: [[4, { System_On: true, Header_PSI: 60.0 }], [6, { Header_PSI: 45.0 }], [12, {}], [8, { Header_PSI: 58.0 }], [10, { Header_PSI: 70.0 }], [16, {}], [6, {}]] },
    { name: 'Short dips and short peaks do not add up', hidden: true, dt: 250, steps: [[4, { System_On: true, Header_PSI: 60.0 }], [8, { Header_PSI: 45.0 }], [4, { Header_PSI: 55.0 }], [8, { Header_PSI: 45.0 }], [4, { Header_PSI: 50.0 }], [16, {}], [16, { Header_PSI: 45.0 }], [12, { Header_PSI: 70.0 }], [4, { Header_PSI: 65.0 }], [12, { Header_PSI: 70.0 }], [24, {}]] },
    { name: 'Duty trip: instant backup, no stop until it clears; skid off resets', hidden: true, dt: 250, steps: [[4, { System_On: true, Header_PSI: 60.0 }], [4, { Duty_Fault: true }], [24, { Header_PSI: 70.0 }], [4, { Duty_Fault: false }], [4, { System_On: false }], [4, { System_On: true, Header_PSI: 30.0 }], [12, {}], [4, { Duty_Fault: true }], [4, { System_On: false }], [6, { System_On: true, Duty_Fault: false, Header_PSI: 60.0 }]] }]
},
{
  id: 'min-flow-recirc', title: 'Pump minimum-flow recirculation valve', diff: 'Easy', topics: ['Hysteresis', 'Interlocks', 'Counters'],
  desc: `<p>A centrifugal process pump overheats if it runs dead-headed. A <b>recirculation valve</b> sends flow back to the suction tank whenever the forward flow is too low. Write the valve logic.</p>
<ul>
<li><code>Recirc_Open</code> TRUE opens the valve. When <code>Pump_Running</code> is FALSE the valve is held <b>open</b>, so the pump is always protected on its next start.</li>
<li>While the pump runs: open when <code>Flow_GPM</code> is <b>below 40.0</b>, close when it is <b>above 60.0</b>. From 40.0 to 60.0 (both included) the valve keeps its last position.</li>
<li><code>Recirc_Opens</code> adds 1 each time the valve <b>opens while the pump is running</b> (a low-flow event). Opening because the pump stopped is not counted, and a pump that starts with the valve already open is not a new event.</li>
<li><code>Low_Flow_Alarm</code> is TRUE while the pump runs with <code>Flow_GPM</code> below 10.0 (the recirc line itself is blocked or the suction is starved).</li>
<li>At power-up every output is FALSE / 0.</li>
</ul>`,
  tags: [
    { name: 'Pump_Running', type: 'BOOL', dir: 'in', d: 'Motor starter aux contact' },
    { name: 'Flow_GPM', type: 'REAL', dir: 'in', d: 'Forward flow, GPM' },
    { name: 'Recirc_Open', type: 'BOOL', dir: 'out', d: 'Recirculation valve solenoid' },
    { name: 'Recirc_Opens', type: 'DINT', dir: 'out', d: 'Low-flow events since power-up' },
    { name: 'Low_Flow_Alarm', type: 'BOOL', dir: 'out', d: 'Running with almost no flow' },
    { name: 'Open_Prev', type: 'BOOL', dir: 'int', d: 'Recirc_Open last scan' }],
  starter: `IF NOT Pump_Running THEN\n  Recirc_Open := 1;\nEND_IF;\n\n// open below 40, close above 60, hold in between\n`,
  hints: ['One IF / ELSIF / ELSIF with no ELSE: pump stopped → open; flow < 40.0 → open; flow > 60.0 → close. Leaving out the ELSE is what makes the deadband hold.', 'For the count, compare Recirc_Open with its value from the last scan (Open_Prev) and only count when Pump_Running is TRUE. Save Open_Prev at the end of the routine.'],
  solution: `// pump stopped: fail to open so the next start is protected
IF NOT Pump_Running THEN
  Recirc_Open := 1;
ELSIF Flow_GPM < 40.0 THEN
  Recirc_Open := 1;
ELSIF Flow_GPM > 60.0 THEN
  Recirc_Open := 0;
END_IF;

// count a low-flow event: valve opened while running
IF Pump_Running AND Recirc_Open AND NOT Open_Prev THEN
  Recirc_Opens := Recirc_Opens + 1;
END_IF;
Open_Prev := Recirc_Open;

Low_Flow_Alarm := Pump_Running AND Flow_GPM < 10.0;
`,
  tests: [
    { name: 'Start, flow builds, flow sags, stop', steps: [[2, {}], [2, { Pump_Running: true, Flow_GPM: 0.0 }], [2, { Flow_GPM: 30.0 }], [2, { Flow_GPM: 50.0 }], [2, { Flow_GPM: 70.0 }], [2, { Flow_GPM: 50.0 }], [2, { Flow_GPM: 35.0 }], [2, { Flow_GPM: 65.0 }], [2, { Pump_Running: false }]] },
    { name: 'Deadband holds, exact limits do not switch', hidden: true, steps: [[2, { Pump_Running: true, Flow_GPM: 80.0 }], [2, { Flow_GPM: 40.0 }], [2, { Flow_GPM: 39.75 }], [2, { Flow_GPM: 60.0 }], [2, { Flow_GPM: 45.0 }], [2, { Flow_GPM: 60.25 }], [2, { Flow_GPM: 55.0 }], [2, { Flow_GPM: 9.5 }], [2, { Flow_GPM: 10.0 }]] },
    { name: 'Only low-flow opens while running are counted', hidden: true, steps: [[2, { Pump_Running: true, Flow_GPM: 70.0 }], [2, { Pump_Running: false }], [2, { Pump_Running: true, Flow_GPM: 20.0 }], [2, { Flow_GPM: 70.0 }], [2, { Pump_Running: false, Flow_GPM: 0.0 }], [2, { Pump_Running: true, Flow_GPM: 70.0 }], [2, { Flow_GPM: 20.0 }], [2, { Flow_GPM: 70.0 }], [2, { Flow_GPM: 20.0 }]] }]
},
{
  id: 'msg-handshake-retry', title: 'PLC-to-PLC message handshake with sequence number and retries', diff: 'Hard', topics: ['Comms', 'CASE', 'Timers', 'Edge detection'],
  desc: `<p>A furnace PLC sends a setpoint to a remote quench PLC through produced / consumed tags. Because the link only copies data, the two sides use a handshake: every message carries a <b>sequence number</b>, and the remote echoes that number back with an acknowledge. Write the sender as a state machine in <code>Step</code>.</p>
<table class="tt"><tr><th>Step</th><th>Meaning</th><th>Outputs</th></tr>
<tr><td>0</td><td>Idle</td><td>all FALSE</td></tr>
<tr><td>10</td><td>Message sent, waiting for the acknowledge</td><td><code>Tx_Valid</code></td></tr>
<tr><td>15</td><td>Resend: one scan with <code>Tx_Valid</code> FALSE so the remote sees a new message, then back to 10</td><td>all FALSE</td></tr>
<tr><td>20</td><td>Acknowledged</td><td><code>Done</code></td></tr>
<tr><td>90</td><td>Failed: no acknowledge after 3 attempts</td><td><code>Error</code></td></tr></table>
<ul>
<li><b>Start:</b> only in step 0, on the <b>rising edge</b> of <code>Send_Req</code>: add 1 to <code>Tx_Seq</code>, copy <code>Cmd_Value</code> into <code>Tx_Data</code> (it must not change during the transaction, even if <code>Cmd_Value</code> does), set <code>Attempt</code> to 1 and go to step 10.</li>
<li><b>Step 10:</b> the message is acknowledged only when <code>Remote_Ack</code> is TRUE <b>and</b> <code>Ack_Seq</code> equals <code>Tx_Seq</code>; then go to 20. An acknowledge with any other number is an old one and is ignored. <code>Resp_Tmr</code> times <b>1000 ms</b> while in step 10. If it is done with no good acknowledge: with <code>Attempt</code> below 3, add 1 to <code>Attempt</code> and go to 15; otherwise go to 90. An acknowledge wins over a timeout on the same scan.</li>
<li><b>Abort:</b> if <code>Send_Req</code> goes FALSE in step 10 or 15, go straight back to 0 (no Done, no Error).</li>
<li>Steps 20 and 90 hold until <code>Send_Req</code> is FALSE, then go to 0. Holding <code>Send_Req</code> on never sends a second message.</li>
<li><code>Tx_Seq</code>, <code>Tx_Data</code> and <code>Attempt</code> keep their values after the transaction ends. The step moves at most once per scan.</li>
</ul>
<p class="note">Scan time is 100 ms.</p>`,
  tags: [
    { name: 'Send_Req', type: 'BOOL', dir: 'in', d: 'Rising edge sends Cmd_Value' },
    { name: 'Cmd_Value', type: 'DINT', dir: 'in', d: 'Value to send' },
    { name: 'Remote_Ack', type: 'BOOL', dir: 'in', d: 'Consumed from the remote' },
    { name: 'Ack_Seq', type: 'DINT', dir: 'in', d: 'Sequence number the remote echoes' },
    { name: 'Step', type: 'DINT', dir: 'out', d: '0, 10, 15, 20, 90' },
    { name: 'Tx_Seq', type: 'DINT', dir: 'out', d: 'Sequence number of the current message' },
    { name: 'Tx_Data', type: 'DINT', dir: 'out', d: 'Produced data' },
    { name: 'Tx_Valid', type: 'BOOL', dir: 'out', d: 'Produced: message is valid' },
    { name: 'Attempt', type: 'DINT', dir: 'out', d: '1..3' },
    { name: 'Done', type: 'BOOL', dir: 'out', d: 'Acknowledged' },
    { name: 'Error', type: 'BOOL', dir: 'out', d: 'Failed after 3 attempts' },
    { name: 'Req_Prev', type: 'BOOL', dir: 'int', d: 'Send_Req last scan' },
    { name: 'Req_Edge', type: 'BOOL', dir: 'int', d: 'One-scan start pulse' },
    { name: 'Resp_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, 1000 ms response timeout' }],
  starter: `Resp_Tmr.PRE := 1000;\nResp_Tmr.TimerEnable := Step = 10;\nTONR(Resp_Tmr);\n\nCASE Step OF\n  0:  // wait for a rising edge of Send_Req\n  10: // ack, timeout or abort\nEND_CASE;\n`,
  hints: ['Run the timer before the CASE with TimerEnable := Step = 10. Step 15 lasts one scan, and that one scan with the enable FALSE is what resets the timer for the next attempt.', 'In step 10 order the IF as: NOT Send_Req → 0; ELSIF Remote_Ack AND Ack_Seq = Tx_Seq → 20; ELSIF Resp_Tmr.DN → retry or fail. Checking only Remote_Ack completes a new message on the remote\'s old acknowledge.'],
  solution: `// response timeout, only while waiting
Resp_Tmr.PRE := 1000;
Resp_Tmr.TimerEnable := Step = 10;
TONR(Resp_Tmr);

Req_Edge := Send_Req AND NOT Req_Prev;
Req_Prev := Send_Req;

CASE Step OF
  0:
    IF Req_Edge THEN
      Tx_Seq := Tx_Seq + 1;
      Tx_Data := Cmd_Value;   // latched for the whole transaction
      Attempt := 1;
      Step := 10;
    END_IF;
  10:
    IF NOT Send_Req THEN
      Step := 0;              // aborted
    ELSIF Remote_Ack AND Ack_Seq = Tx_Seq THEN
      Step := 20;             // only an ack for THIS message counts
    ELSIF Resp_Tmr.DN THEN
      IF Attempt < 3 THEN
        Attempt := Attempt + 1;
        Step := 15;
      ELSE
        Step := 90;
      END_IF;
    END_IF;
  15:
    IF NOT Send_Req THEN
      Step := 0;
    ELSE
      Step := 10;             // resend, timer restarts from zero
    END_IF;
  20, 90:
    IF NOT Send_Req THEN
      Step := 0;
    END_IF;
END_CASE;

Tx_Valid := Step = 10;
Done := Step = 20;
Error := Step = 90;
`,
  // timeouts land on scans 12, 24 and 36 after the request; checkpoints stay at least 5 scans away
  tests: [
    { name: 'One message acknowledged, then one that times out 3 times', dt: 100, steps: [[3, { Cmd_Value: 1234 }], [4, { Send_Req: true }], [3, { Remote_Ack: true, Ack_Seq: 1 }], [3, { Send_Req: false, Remote_Ack: false }], [5, { Send_Req: true, Cmd_Value: 77 }], [12, {}], [12, {}], [12, {}], [3, { Send_Req: false }]] },
    { name: 'The remote still holds the old acknowledge', hidden: true, dt: 100, steps: [[3, { Send_Req: true, Cmd_Value: 5 }], [3, { Remote_Ack: true, Ack_Seq: 1 }], [3, { Send_Req: false }], [4, { Send_Req: true, Cmd_Value: 6 }], [4, { Cmd_Value: 99 }], [3, { Ack_Seq: 2 }], [3, { Send_Req: false, Remote_Ack: false }]] },
    { name: 'Ack on the last attempt, held request, abort, attempt resets', hidden: true, dt: 100, steps: [[3, { Send_Req: true, Cmd_Value: 10 }], [26, {}], [3, { Remote_Ack: true, Ack_Seq: 1 }], [20, {}], [3, { Send_Req: false, Remote_Ack: false }], [5, { Send_Req: true, Cmd_Value: 11 }], [3, { Send_Req: false }], [3, { Send_Req: true, Cmd_Value: 12 }]] }]
},
{
  id: 'prelube-permissive', title: 'Main drive pre-lube permissive with lube pressure trip', diff: 'Easy', topics: ['Interlocks', 'Timers', 'Latching'],
  desc: `<p>A large gearbox drive must not turn until its lube oil pump has built pressure. Pressing start runs the lube pump first; the main motor follows once lube pressure is proven. Losing lube pressure while the main motor runs is a trip.</p>
<ul>
<li><code>Start_PB</code> latches <code>Run_Req</code>. <code>Stop_PB</code> is TRUE while pressed and drops it; Stop wins if both are pressed. Start is ignored while <code>Lube_Fault</code> is on.</li>
<li><code>Lube_Pump</code> runs whenever <code>Run_Req</code> is on.</li>
<li><code>Main_Motor</code> runs once <code>Lube_Press_OK</code> has been TRUE <b>without a break for 3 s</b> while <code>Run_Req</code> is on (use <code>Prelube_Tmr</code>). A pressure dip during pre-lube is not a fault: the 3 s simply starts again from zero.</li>
<li>If <code>Lube_Press_OK</code> goes FALSE while <code>Main_Motor</code> is running, latch <code>Lube_Fault</code> and drop <code>Run_Req</code>, which stops both pumps.</li>
<li><code>Reset_PB</code> clears <code>Lube_Fault</code>. Nothing restarts by itself: the operator must press start again.</li>
</ul>
<p class="note">Scan time is 250 ms.</p>`,
  tags: [
    { name: 'Start_PB', type: 'BOOL', dir: 'in', d: 'Momentary' },
    { name: 'Stop_PB', type: 'BOOL', dir: 'in', d: 'TRUE while pressed' },
    { name: 'Reset_PB', type: 'BOOL', dir: 'in', d: 'Fault reset' },
    { name: 'Lube_Press_OK', type: 'BOOL', dir: 'in', d: 'Lube pressure switch made' },
    { name: 'Lube_Pump', type: 'BOOL', dir: 'out', d: 'Lube pump starter' },
    { name: 'Main_Motor', type: 'BOOL', dir: 'out', d: 'Main drive starter' },
    { name: 'Lube_Fault', type: 'BOOL', dir: 'out', d: 'Latched: lube pressure lost while running' },
    { name: 'Run_Req', type: 'BOOL', dir: 'int', d: 'Sealed-in run request' },
    { name: 'Prelube_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, 3 s proven pressure' }],
  starter: `Prelube_Tmr.PRE := 3000;\n\n// Run_Req seal-in: start OR itself, AND NOT stop ...\n`,
  hints: ['Enable the TONR with Run_Req AND Lube_Press_OK. A TONR clears the moment its enable drops, so any dip restarts the 3 s, and Main_Motor := Prelube_Tmr.DN.', 'Check for the trip with last scan\'s Main_Motor (before you recompute it) and NOT Lube_Press_OK, then put NOT Lube_Fault in the Run_Req seal-in so the trip also stops the lube pump and blocks Start.'],
  solution: `// reset first, so a trip on the same scan still wins
IF Reset_PB THEN
  Lube_Fault := 0;
END_IF;

// pressure lost while the main motor was running (last scan's value)
IF Main_Motor AND NOT Lube_Press_OK THEN
  Lube_Fault := 1;
END_IF;

// seal-in: stop and fault both win over start
Run_Req := (Start_PB OR Run_Req) AND NOT Stop_PB AND NOT Lube_Fault;
Lube_Pump := Run_Req;

// pressure proven without a break for 3 s
Prelube_Tmr.PRE := 3000;
Prelube_Tmr.TimerEnable := Run_Req AND Lube_Press_OK;
TONR(Prelube_Tmr);

Main_Motor := Prelube_Tmr.DN;
`,
  // Prelube_Tmr is done on the 13th enabled scan; checkpoints stay at least 3 scans away
  tests: [
    { name: 'Normal start and stop', dt: 250, steps: [[2, {}], [1, { Start_PB: true }], [1, { Start_PB: false }], [4, {}], [5, { Lube_Press_OK: true }], [12, {}], [1, { Stop_PB: true }], [3, { Stop_PB: false }]] },
    { name: 'Trip on lost pressure, reset, restart', dt: 250, steps: [[1, { Start_PB: true }], [1, { Start_PB: false, Lube_Press_OK: true }], [16, {}], [3, { Lube_Press_OK: false }], [3, { Lube_Press_OK: true }], [1, { Start_PB: true }], [1, { Start_PB: false }], [1, { Reset_PB: true }], [1, { Reset_PB: false }], [1, { Start_PB: true }], [1, { Start_PB: false }], [16, {}]] },
    { name: 'Pressure dip during pre-lube restarts the 3 s', hidden: true, dt: 250, steps: [[1, { Start_PB: true }], [1, { Start_PB: false, Lube_Press_OK: true }], [8, {}], [1, { Lube_Press_OK: false }], [8, { Lube_Press_OK: true }], [8, {}]] },
    { name: 'Stop beats start; stop during pre-lube', hidden: true, dt: 250, steps: [[1, { Start_PB: true, Stop_PB: true }], [1, { Start_PB: false, Stop_PB: false }], [1, { Start_PB: true }], [1, { Start_PB: false, Lube_Press_OK: true }], [6, {}], [1, { Stop_PB: true }], [1, { Stop_PB: false }], [1, { Start_PB: true }], [8, { Start_PB: false }], [8, {}]] }]
},
{
  id: 'flow-paced-dosing', title: 'Flow-paced chemical dosing pump', diff: 'Hard', topics: ['REAL math', 'Integration', 'Timers', 'Queues'],
  desc: `<p>A metering pump doses chlorine into a water main in proportion to flow. The pump takes one stroke per pulse on <code>Stroke_Out</code>, and each stroke is meant for <code>Liters_Per_Stroke</code> of water. Strokes come in bursts when the flow is high, so they are queued and sent at the pump's top pulse rate.</p>
<ul>
<li><b>Integrate:</b> while <code>Enable</code> is TRUE, add <code>Flow_LPM</code> × <code>Scan_Time_ms</code> ÷ 60000 to <code>Vol_Accum</code> (litres). A flow of 0 or less adds nothing.</li>
<li><b>Queue:</b> every time <code>Vol_Accum</code> reaches <code>Liters_Per_Stroke</code> (≥), subtract <code>Liters_Per_Stroke</code> from it (keep the remainder, don't zero it) and add 1 to <code>Pending</code>. One scan can earn several strokes. If <code>Liters_Per_Stroke</code> is 0 or less, no strokes are queued and the volume just keeps adding up.</li>
<li><b>Limit:</b> <code>Pending</code> never goes above <b>10</b>. A stroke that doesn't fit is dropped and latches <code>Overrun</code>.</li>
<li><b>Pulse:</b> <code>Stroke_Out</code> stays on for <b>500 ms</b> (<code>On_Tmr</code>), then off for at least <b>500 ms</b> (<code>Off_Tmr</code>, with <code>Resting</code> TRUE meanwhile). When the pump output is neither on nor resting and <code>Pending</code> &gt; 0, start a pulse on that scan: take 1 off <code>Pending</code> and add 1 to <code>Stroke_Count</code>. Queue first, then pulse, so a stroke earned this scan can go out this scan.</li>
<li><code>Enable</code> FALSE clears <code>Vol_Accum</code>, <code>Pending</code>, <code>Stroke_Out</code>, <code>Resting</code> and <code>Overrun</code>. <code>Stroke_Count</code> is a running total and is never cleared.</li>
</ul>
<p class="note">Scan time is 250 ms.</p>`,
  tags: [
    { name: 'Enable', type: 'BOOL', dir: 'in', d: 'Dosing enabled' },
    { name: 'Flow_LPM', type: 'REAL', dir: 'in', d: 'Water main flow, L/min' },
    { name: 'Scan_Time_ms', type: 'DINT', dir: 'in', d: 'Task period' },
    { name: 'Liters_Per_Stroke', type: 'REAL', dir: 'in', d: 'Water per pump stroke' },
    { name: 'Stroke_Out', type: 'BOOL', dir: 'out', d: 'Pulse to the metering pump' },
    { name: 'Vol_Accum', type: 'REAL', dir: 'out', d: 'Litres not yet dosed' },
    { name: 'Pending', type: 'DINT', dir: 'out', d: 'Strokes waiting, 0..10' },
    { name: 'Stroke_Count', type: 'DINT', dir: 'out', d: 'Strokes sent, running total' },
    { name: 'Overrun', type: 'BOOL', dir: 'out', d: 'Latched: a stroke was dropped' },
    { name: 'Resting', type: 'BOOL', dir: 'int', d: 'Off time after a pulse' },
    { name: 'On_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, 500 ms pulse' },
    { name: 'Off_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, 500 ms rest' }],
  starter: `On_Tmr.PRE := 500;\nOn_Tmr.TimerEnable := Stroke_Out;\nTONR(On_Tmr);\n\nOff_Tmr.PRE := 500;\nOff_Tmr.TimerEnable := Resting;\nTONR(Off_Tmr);\n\nIF Enable THEN\n  // integrate, queue, pulse\nEND_IF;\n`,
  hints: ['Queue with a WHILE Vol_Accum >= Liters_Per_Stroke loop that subtracts each time, guarded by IF Liters_Per_Stroke > 0.0 so it can never loop forever. A single IF only earns one stroke per scan, and zeroing Vol_Accum throws away the part of the next stroke you already measured.', 'Run the pulse as three states with Stroke_Out and Resting: on until On_Tmr.DN, then resting until Off_Tmr.DN, then idle. Check for a new pulse after the state updates, when both are FALSE.'],
  solution: `On_Tmr.PRE := 500;
On_Tmr.TimerEnable := Stroke_Out;
TONR(On_Tmr);

Off_Tmr.PRE := 500;
Off_Tmr.TimerEnable := Resting;
TONR(Off_Tmr);

IF NOT Enable THEN
  Vol_Accum := 0.0;
  Pending := 0;
  Stroke_Out := 0;
  Resting := 0;
  Overrun := 0;
ELSE
  // integrate the flow, litres
  IF Flow_LPM > 0.0 THEN
    Vol_Accum := Vol_Accum + Flow_LPM * Scan_Time_ms / 60000.0;
  END_IF;

  // queue every whole stroke, keep the remainder
  IF Liters_Per_Stroke > 0.0 THEN
    WHILE Vol_Accum >= Liters_Per_Stroke DO
      Vol_Accum := Vol_Accum - Liters_Per_Stroke;
      IF Pending < 10 THEN
        Pending := Pending + 1;
      ELSE
        Overrun := 1;          // queue full: this stroke is lost
      END_IF;
    END_WHILE;
  END_IF;

  // pulse: on 500 ms, then rest 500 ms
  IF Stroke_Out THEN
    IF On_Tmr.DN THEN
      Stroke_Out := 0;
      Resting := 1;
    END_IF;
  ELSIF Resting THEN
    IF Off_Tmr.DN THEN
      Resting := 0;
    END_IF;
  END_IF;

  IF NOT Stroke_Out AND NOT Resting AND Pending > 0 THEN
    Stroke_Out := 1;
    Pending := Pending - 1;
    Stroke_Count := Stroke_Count + 1;
  END_IF;
END_IF;
`,
  // one pulse cycle takes 6 scans; strokes in the steady tests are 8+ scans apart, so counts don't depend on pulse timing
  tests: [
    { name: 'Steady flow, one stroke per litre', dt: 250, steps: [[2, { Scan_Time_ms: 250, Liters_Per_Stroke: 1.0 }], [5, { Enable: true, Flow_LPM: 30.0 }], [16, {}], [8, {}], [10, { Flow_LPM: 0.0 }], [1, { Enable: false }]] },
    { name: 'Remainder carries over', hidden: true, dt: 250, steps: [[10, { Enable: true, Scan_Time_ms: 250, Liters_Per_Stroke: 1.0, Flow_LPM: 45.0 }], [10, { Flow_LPM: 0.0 }], [6, { Flow_LPM: 30.0 }], [10, { Flow_LPM: -5.0 }]] },
    { name: 'Flow spike fills the queue', hidden: true, dt: 250, steps: [[1, { Enable: true, Scan_Time_ms: 250, Liters_Per_Stroke: 0.5, Flow_LPM: 1200.0 }], [1, {}], [80, { Flow_LPM: 0.0 }], [1, { Enable: false }], [2, { Enable: true, Flow_LPM: 60.0, Liters_Per_Stroke: 0.0 }]] }]
},
{
  id: 'redundant-tx-high-select', title: 'Redundant pressure transmitters: high select with deviation alarm', diff: 'Easy', topics: ['Analog', 'Signal selection', 'Alarms'],
  desc: `<p>A furnace quench tank's gas header has two pressure transmitters, A and B, on the same tap. The overpressure interlock uses the <b>higher</b> reading so a transmitter that fails low can never hide a real overpressure. Each transmitter also has a quality bit from its analog input card. Write the selection logic.</p>
<ul>
<li>Both good (<code>A_Bad</code> and <code>B_Bad</code> FALSE): <code>PV</code> is the higher of <code>PT_A</code> and <code>PT_B</code>. <code>Source</code> is 1 when A is used, 2 when B is used. On a tie use A.</li>
<li>Only one good: <code>PV</code> is the good transmitter and <code>Source</code> says which (1 or 2). A bad transmitter is never used, whatever it reads.</li>
<li>Both bad: <code>PV</code> <b>holds its last value</b> (0.0 at power-up), <code>Source</code> is 0 and <code>Both_Bad</code> is TRUE. <code>Both_Bad</code> is FALSE otherwise.</li>
<li><code>Deviation_Alm</code> is TRUE when both are good and they differ by <b>more than 5.0</b> psi, in either direction. A difference of exactly 5.0 is not an alarm. It is FALSE whenever either transmitter is bad.</li>
</ul>`,
  tags: [
    { name: 'PT_A', type: 'REAL', dir: 'in', d: 'Transmitter A, psi' },
    { name: 'PT_B', type: 'REAL', dir: 'in', d: 'Transmitter B, psi' },
    { name: 'A_Bad', type: 'BOOL', dir: 'in', d: 'A out of range / channel fault' },
    { name: 'B_Bad', type: 'BOOL', dir: 'in', d: 'B out of range / channel fault' },
    { name: 'PV', type: 'REAL', dir: 'out', d: 'Selected pressure, psi' },
    { name: 'Source', type: 'DINT', dir: 'out', d: '0 none, 1 A, 2 B' },
    { name: 'Deviation_Alm', type: 'BOOL', dir: 'out', d: 'A and B disagree by more than 5 psi' },
    { name: 'Both_Bad', type: 'BOOL', dir: 'out', d: 'No good transmitter' }],
  starter: `IF NOT A_Bad AND NOT B_Bad THEN\n  // both good: pick the higher one\nEND_IF;\n`,
  hints: ['One IF / ELSIF / ELSIF / ELSE on the quality bits: both good, only A good, only B good, both bad. Leave PV out of the both-bad branch so it keeps its last value.', 'ABS(PT_A - PT_B) gives the difference in either direction. Put the quality bits in the same expression so a bad transmitter cannot raise the alarm.'],
  solution: `IF NOT A_Bad AND NOT B_Bad THEN
  // both good: high select, A wins a tie
  IF PT_A >= PT_B THEN
    PV := PT_A;
    Source := 1;
  ELSE
    PV := PT_B;
    Source := 2;
  END_IF;
ELSIF NOT A_Bad THEN
  PV := PT_A;
  Source := 1;
ELSIF NOT B_Bad THEN
  PV := PT_B;
  Source := 2;
ELSE
  Source := 0;          // nothing good: PV holds its last value
END_IF;

Both_Bad := A_Bad AND B_Bad;
Deviation_Alm := NOT A_Bad AND NOT B_Bad AND ABS(PT_A - PT_B) > 5.0;
`,
  tests: [
    { name: 'High select, deviation, one bad, both bad', steps: [[2, { PT_A: 100.0, PT_B: 98.0 }], [2, { PT_B: 103.0 }], [2, { PT_B: 106.0 }], [2, { B_Bad: true }], [2, { A_Bad: true }]] },
    { name: 'Tie, exact 5.0, a bad transmitter reading high', hidden: true, steps: [[2, { PT_A: 50.0, PT_B: 50.0 }], [2, { PT_A: 55.0 }], [2, { PT_A: 44.75 }], [2, { A_Bad: true, PT_A: 250.0 }], [2, { B_Bad: true }], [2, { A_Bad: false }]] },
    { name: 'Both bad holds the last good value', hidden: true, steps: [[2, { A_Bad: true, B_Bad: true, PT_A: 10.0, PT_B: 20.0 }], [2, { B_Bad: false }], [2, { B_Bad: true, PT_B: 80.0 }], [2, { PT_A: 5.0 }], [2, { A_Bad: false }]] }]
},
{
  id: 'rbe-scada-scheduler', title: 'Report-by-exception to SCADA (deadband, heartbeat, 3 per scan)', diff: 'Hard', topics: ['Comms', 'Arrays', 'Bit manipulation'],
  desc: `<p>A pump skid PLC sends 8 analog values to SCADA over a slow radio link. Sending all 8 every scan would swamp the link, so it uses <b>report by exception</b>: a channel is sent only when it has changed enough since it was <i>last sent</i>, or when it has not been sent for a long time (a heartbeat, so SCADA knows the value is still live). The radio can take at most <b>3 values per scan</b>. Write the scheduler.</p>
<p>Every scan, in this order:</p>
<ol>
<li>Add <code>Scan_Time_ms</code> to every <code>Age_ms[i]</code> (time since channel <code>i</code> was last sent).</li>
<li>Clear <code>Tx_Mask</code> and <code>Tx_Count</code>.</li>
<li>Look at the 8 channels in <b>round-robin</b> order, starting at <code>Next_Ch</code> and wrapping 7 → 0. A channel is <b>due</b> when <code>ABS(Value[i] - Last_Sent[i])</code> is <b>greater than</b> <code>Deadband</code>, or when <code>Max_Age_ms</code> is above 0 and <code>Age_ms[i]</code> is at least <code>Max_Age_ms</code>. (<code>Max_Age_ms</code> of 0 or less turns the heartbeat off.)</li>
<li>Send each due channel, until 3 have been sent this scan: copy <code>Value[i]</code> into <code>Last_Sent[i]</code>, set <code>Age_ms[i]</code> to 0, set bit <code>i</code> of <code>Tx_Mask</code>, and add 1 to <code>Tx_Count</code> and <code>Total_Sent</code>. A due channel that does not fit waits for a later scan; its <code>Last_Sent</code> is not touched.</li>
<li>If anything was sent, <code>Next_Ch</code> becomes the channel <b>after the last one sent</b> (7 → 0), so a busy channel can never starve the others. If nothing was sent it does not change.</li>
</ol>
<p class="note">At power-up every value, <code>Last_Sent</code> and <code>Next_Ch</code> are 0. Scan time is 100 ms.</p>`,
  tags: [
    { name: 'Value', type: 'REAL', dim: 8, dir: 'in', d: 'ARRAY[0..7] OF REAL, live values' },
    { name: 'Deadband', type: 'REAL', dir: 'in', d: 'Change needed to send' },
    { name: 'Max_Age_ms', type: 'DINT', dir: 'in', d: 'Heartbeat period, 0 = off' },
    { name: 'Scan_Time_ms', type: 'DINT', dir: 'in', d: 'Task period' },
    { name: 'Last_Sent', type: 'REAL', dim: 8, dir: 'out', d: 'ARRAY[0..7] OF REAL, what SCADA has' },
    { name: 'Tx_Mask', type: 'DINT', dir: 'out', d: 'Bit i = channel i sent this scan' },
    { name: 'Tx_Count', type: 'DINT', dir: 'out', d: 'Channels sent this scan, 0..3' },
    { name: 'Total_Sent', type: 'DINT', dir: 'out', d: 'Running total of values sent' },
    { name: 'Next_Ch', type: 'DINT', dir: 'out', d: 'Where the next scan starts looking' },
    { name: 'Age_ms', type: 'DINT', dim: 8, dir: 'int', d: 'ARRAY[0..7] OF DINT, ms since sent' },
    { name: 'k', type: 'DINT', dir: 'int', d: 'Loop count' },
    { name: 'Ch', type: 'DINT', dir: 'int', d: 'Channel being checked' },
    { name: 'Last_Ch', type: 'DINT', dir: 'int', d: 'Last channel sent this scan' },
    { name: 'Due', type: 'BOOL', dir: 'int', d: 'Channel needs sending' }],
  starter: `FOR k := 0 TO 7 DO\n  Age_ms[k] := Age_ms[k] + Scan_Time_ms;\nEND_FOR;\n\nTx_Mask := 0;\nTx_Count := 0;\n\nFOR k := 0 TO 7 DO\n  Ch := (Next_Ch + k) MOD 8;\n  // is Ch due? does it fit?\nEND_FOR;\n`,
  hints: ['Compare against Last_Sent, not against last scan\'s Value. A level that creeps up 0.25 per scan never moves 1.0 in one scan, but it does move 1.0 from what SCADA was last told.', 'Loop k from 0 to 7 and use Ch := (Next_Ch + k) MOD 8. Remember the last channel you sent in a tag, and after the loop set Next_Ch := (Last_Ch + 1) MOD 8 only if Tx_Count > 0. Set the mask bit with Tx_Mask.[Ch] := 1.'],
  solution: `// 1. age every channel
FOR k := 0 TO 7 DO
  Age_ms[k] := Age_ms[k] + Scan_Time_ms;
END_FOR;

// 2. new scan, nothing sent yet
Tx_Mask := 0;
Tx_Count := 0;

// 3-4. round-robin from Next_Ch, at most 3 per scan
FOR k := 0 TO 7 DO
  Ch := (Next_Ch + k) MOD 8;
  IF Tx_Count < 3 THEN
    Due := ABS(Value[Ch] - Last_Sent[Ch]) > Deadband;
    IF Max_Age_ms > 0 AND Age_ms[Ch] >= Max_Age_ms THEN
      Due := 1;
    END_IF;
    IF Due THEN
      Last_Sent[Ch] := Value[Ch];
      Age_ms[Ch] := 0;
      Tx_Mask.[Ch] := 1;
      Tx_Count := Tx_Count + 1;
      Total_Sent := Total_Sent + 1;
      Last_Ch := Ch;
    END_IF;
  END_IF;
END_FOR;

// 5. next scan starts after the last channel sent
IF Tx_Count > 0 THEN
  Next_Ch := (Last_Ch + 1) MOD 8;
END_IF;
`,
  // heartbeat checkpoints are 5+ scans from every heartbeat, so a solution that ages after the check (one scan late) still passes
  tests: [
    { name: 'Deadband and round-robin start', dt: 100, steps: [[2, { Scan_Time_ms: 100, Deadband: 1.0, Max_Age_ms: 0 }], [1, { Value: [5.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0] }], [1, { Value: [5.5, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0] }], [1, { Value: [6.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0] }], [1, { Value: [6.25, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0] }], [1, { Value: [6.25, -3.0, 0.0, 0.0, 0.0, 0.0, 0.0, 2.0] }], [3, {}]] },
    { name: 'Heartbeat, and a change restarts the age', dt: 100, steps: [[1, { Scan_Time_ms: 100, Deadband: 1.0, Max_Age_ms: 2000 }], [9, {}], [5, { Value: [5.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0] }], [12, {}], [9, {}], [10, {}]] },
    { name: 'Slow drift is reported against the last value sent', hidden: true, dt: 100, steps: [[1, { Scan_Time_ms: 100, Deadband: 1.0, Max_Age_ms: 0, Value: [0.0, 0.0, 0.25, 0.0, 0.0, 0.0, 0.0, 0.0] }], [1, { Value: [0.0, 0.0, 0.5, 0.0, 0.0, 0.0, 0.0, 0.0] }], [1, { Value: [0.0, 0.0, 0.75, 0.0, 0.0, 0.0, 0.0, 0.0] }], [1, { Value: [0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0] }], [1, { Value: [0.0, 0.0, 1.25, 0.0, 0.0, 0.0, 0.0, 0.0] }], [1, { Value: [0.0, 0.0, 1.75, 0.0, 0.0, 0.0, 0.0, 0.0] }], [1, { Value: [0.0, 0.0, 2.25, 0.0, -2.0, 0.0, 0.0, 0.0] }], [1, { Value: [0.0, 0.0, 2.5, 0.0, -2.0, 0.0, 0.0, 0.0] }], [2, {}]] },
    { name: 'Busy link: 3 per scan, nobody starves', hidden: true, dt: 100, steps: [[1, { Scan_Time_ms: 100, Deadband: 1.0, Max_Age_ms: 0, Value: [10.0, 10.0, 10.0, 10.0, 10.0, 10.0, 10.0, 10.0] }], [1, { Value: [20.0, 20.0, 20.0, 20.0, 20.0, 20.0, 20.0, 20.0] }], [1, { Value: [10.0, 10.0, 10.0, 10.0, 10.0, 10.0, 10.0, 10.0] }], [1, { Value: [20.0, 20.0, 20.0, 20.0, 20.0, 20.0, 20.0, 20.0] }], [1, { Value: [10.0, 10.0, 10.0, 10.0, 10.0, 10.0, 10.0, 10.0] }], [1, {}], [1, {}], [1, {}], [2, {}]] }]
},
{
  id: 'stack-light-horn', title: 'Line stack light and horn with silence (new faults re-sound)', diff: 'Easy', topics: ['Alarms', 'Bit manipulation', 'Edge detection'],
  desc: `<p>A packaging line has a three-colour stack light and a horn. Each line fault is one bit of the DINT <code>Fault_Word</code> (bit 0 = guard door, bit 1 = low air, bit 2 = drive fault, and so on). Write the logic for the light and the horn.</p>
<ul>
<li><code>Red_Light</code> is on while <b>any</b> fault bit is on.</li>
<li><code>Amber_Light</code> is on while <code>Warn_Active</code> is on <b>and no fault is active</b> (red takes over).</li>
<li><code>Green_Light</code> is on while <code>Line_Running</code> is on and no fault is active.</li>
<li><code>Horn</code> turns on whenever a fault bit comes on that <b>was not on last scan</b>, even if other faults are already active. It stays on until <code>Silence_PB</code> is pressed or until every fault has cleared.</li>
<li>A fault <b>clearing</b> must never sound the horn. A fault that clears and later comes back is new again.</li>
</ul>
<p class="note">Keep last scan's fault word in <code>Prev_Faults</code>. At power-up everything is 0.</p>`,
  tags: [
    { name: 'Fault_Word', type: 'DINT', dir: 'in', d: 'One bit per fault' },
    { name: 'Warn_Active', type: 'BOOL', dir: 'in', d: 'Any warning (low supply, etc.)' },
    { name: 'Line_Running', type: 'BOOL', dir: 'in', d: 'Line in auto and running' },
    { name: 'Silence_PB', type: 'BOOL', dir: 'in', d: 'Horn silence button' },
    { name: 'Red_Light', type: 'BOOL', dir: 'out', d: 'Fault' },
    { name: 'Amber_Light', type: 'BOOL', dir: 'out', d: 'Warning' },
    { name: 'Green_Light', type: 'BOOL', dir: 'out', d: 'Running OK' },
    { name: 'Horn', type: 'BOOL', dir: 'out', d: 'Audible alarm' },
    { name: 'Prev_Faults', type: 'DINT', dir: 'int', d: 'Fault_Word last scan' },
    { name: 'New_Faults', type: 'DINT', dir: 'int', d: 'Bits that just came on' }],
  starter: `// bits that are on now but were off last scan\nNew_Faults := 0; // fix me\n\nPrev_Faults := Fault_Word;\n`,
  hints: ['A fault is new when its bit is 1 now and was 0 last scan: Fault_Word AND NOT Prev_Faults keeps exactly those bits. NOT on a DINT flips all 32 bits.', 'Treating "Fault_Word &lt;&gt; 0 went TRUE" as the trigger misses a second fault while the first is still on. Treating "Fault_Word changed" sounds the horn when a fault clears.'],
  solution: `// bits that are on now but were off last scan
New_Faults := Fault_Word AND NOT Prev_Faults;
Prev_Faults := Fault_Word;

// horn: silence or all-clear turns it off, a new fault turns it on
IF Silence_PB OR Fault_Word = 0 THEN
  Horn := 0;
END_IF;
IF New_Faults <> 0 THEN
  Horn := 1;
END_IF;

// stack light
Red_Light := Fault_Word <> 0;
Amber_Light := Warn_Active AND (Fault_Word = 0);
Green_Light := Line_Running AND (Fault_Word = 0);
`,
  tests: [
    { name: 'Fault, silence, clear, warning', dt: 100, steps: [[2, { Line_Running: true }], [2, { Fault_Word: 4 }], [2, { Silence_PB: true }], [2, { Silence_PB: false }], [2, { Fault_Word: 0 }], [2, { Warn_Active: true }], [2, { Fault_Word: 2 }], [2, { Fault_Word: 0 }], [2, { Warn_Active: false }]] },
    { name: 'A second fault re-sounds the horn', hidden: true, dt: 100, steps: [[2, { Line_Running: true, Fault_Word: 1 }], [2, { Silence_PB: true }], [2, { Silence_PB: false }], [2, { Fault_Word: 3 }], [2, { Silence_PB: true }], [2, { Silence_PB: false, Fault_Word: 7 }], [2, { Silence_PB: true }], [2, { Silence_PB: false, Fault_Word: -2147483641 }]] },
    { name: 'A fault clearing stays quiet, a returning fault is new', hidden: true, dt: 100, steps: [[2, { Fault_Word: 3, Warn_Active: true }], [2, { Silence_PB: true }], [2, { Silence_PB: false }], [2, { Fault_Word: 1 }], [2, { Fault_Word: 3 }], [2, { Silence_PB: true }], [2, { Silence_PB: false, Fault_Word: 2 }], [2, { Fault_Word: 0 }], [2, { Fault_Word: 2 }]] }]
},
{
  id: 'vacuum-pumpdown', title: 'Vacuum furnace pump-down with crossover', diff: 'Hard', topics: ['CASE', 'Sequencing', 'Timers', 'Interlocks'],
  desc: `<p>A vacuum heat-treat furnace is pumped down in stages: a mechanical roughing pump takes it from atmosphere, a Roots blower joins in lower down, and a high-vacuum pump finishes the job. The high-vacuum pump must <b>never</b> see a high pressure, and the roughing line and the high-vacuum line must <b>never</b> be open together. Write the sequence as a <code>CASE</code> on <code>Step</code>. Pressure comes in as <code>Pressure_um</code> (microns; atmosphere is 760000.0).</p>
<div class="scroll"><table class="tt"><tr><th>Step</th><th>Name</th><th>Outputs on</th><th>Leaves when</th></tr>
<tr><td>0</td><td>Idle</td><td>none</td><td>a <b>press</b> of <code>Start_PB</code> (rising edge) without <code>Stop_PB</code> → 10. A held Start must not restart the furnace.</td></tr>
<tr><td>10</td><td>Roughing</td><td>Rough_Pump, Rough_Valve</td><td><code>Pressure_um</code> ≤ 20000.0 → 20. Otherwise after <b>20 s</b> in this step → 90 with <code>Fault_Code</code> = 1.</td></tr>
<tr><td>20</td><td>Blower</td><td>Rough_Pump, Rough_Valve, Blower</td><td><code>Pressure_um</code> ≤ 100.0 → 30. Otherwise after <b>30 s</b> in this step → 90 with <code>Fault_Code</code> = 2.</td></tr>
<tr><td>30</td><td>Crossover</td><td>Rough_Pump, Blower (both valves closed)</td><td>after <b>1 s</b> → 40, so the roughing valve is proven shut before the high-vacuum valve opens.</td></tr>
<tr><td>40</td><td>High vacuum</td><td>Rough_Pump, Blower, HiVac_Valve</td><td><code>Pressure_um</code> &gt; 150.0 (a leak, or the crossover was lost) → 90 with <code>Fault_Code</code> = 3.</td></tr>
<tr><td>90</td><td>Fault</td><td><code>Fault</code> only, pumps and valves off</td><td><code>Reset_PB</code> → 0 and <code>Fault_Code</code> back to 0.</td></tr></table></div>
<ul>
<li><b>Each step's time starts from zero</b> when the step is entered: a slow roughing step must not eat into the blower's 30 s.</li>
<li><code>Stop_PB</code> sends any step back to 0, <b>except 90</b>. Only a reset clears a fault, and <code>Fault_Code</code> holds until then.</li>
<li><code>Vac_Ready</code> is on in step 40 once <code>Pressure_um</code> has been ≤ 1.0 for <b>2 s without a break</b>. Any reading above 1.0 starts the 2 s again.</li>
</ul>
<p class="note">Scan time is 100 ms.</p>`,
  tags: [
    { name: 'Start_PB', type: 'BOOL', dir: 'in', d: '' },
    { name: 'Stop_PB', type: 'BOOL', dir: 'in', d: 'TRUE = stop' },
    { name: 'Reset_PB', type: 'BOOL', dir: 'in', d: 'Fault reset' },
    { name: 'Pressure_um', type: 'REAL', dir: 'in', d: 'Chamber pressure, microns' },
    { name: 'Step', type: 'DINT', dir: 'out', d: '0, 10, 20, 30, 40, 90' },
    { name: 'Rough_Pump', type: 'BOOL', dir: 'out', d: 'Mechanical pump' },
    { name: 'Blower', type: 'BOOL', dir: 'out', d: 'Roots blower' },
    { name: 'Rough_Valve', type: 'BOOL', dir: 'out', d: 'Roughing line valve' },
    { name: 'HiVac_Valve', type: 'BOOL', dir: 'out', d: 'High-vacuum valve' },
    { name: 'Vac_Ready', type: 'BOOL', dir: 'out', d: 'OK to heat' },
    { name: 'Fault', type: 'BOOL', dir: 'out', d: 'Pump-down fault' },
    { name: 'Fault_Code', type: 'DINT', dir: 'out', d: '1 rough, 2 blower, 3 crossover lost' },
    { name: 'Step_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, time in step' },
    { name: 'Ready_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, 2 s at vacuum' },
    { name: 'Last_Step', type: 'DINT', dir: 'int', d: 'Step on the previous scan' },
    { name: 'Start_Prev', type: 'BOOL', dir: 'int', d: 'Start_PB last scan' },
    { name: 'Start_Edge', type: 'BOOL', dir: 'int', d: 'Start pressed this scan' }],
  starter: `Start_Edge := Start_PB AND NOT Start_Prev;\nStart_Prev := Start_PB;\n\nCASE Step OF\n  0: IF Start_Edge AND NOT Stop_PB THEN\n       Step := 10;\n     END_IF;\n  // 10, 20, 30, 40, 90 ...\nEND_CASE;\n`,
  hints: ['One step timer can serve steps 10, 20 and 30 if it resets on every step change. Enable it only while Step = Last_Step (and save Last_Step := Step after the TONR call): the scan after a change the enable is FALSE, which clears ACC. Set Step_Tmr.PRE from the step before calling TONR.', 'Drive the outputs from Step after the CASE, never inside it, so a step change can\'t leave a valve on. Ready_Tmr is a separate TONR enabled by Step = 40 AND Pressure_um &lt;= 1.0; a TONR clears the moment its enable drops.'],
  solution: `// start on a press, not a held button
Start_Edge := Start_PB AND NOT Start_Prev;
Start_Prev := Start_PB;

// one step timer, restarted on every step change
IF Step = 10 THEN
  Step_Tmr.PRE := 20000;
ELSIF Step = 20 THEN
  Step_Tmr.PRE := 30000;
ELSE
  Step_Tmr.PRE := 1000;
END_IF;
Step_Tmr.TimerEnable := (Step = Last_Step) AND (Step >= 10) AND (Step <= 30);
TONR(Step_Tmr);
Last_Step := Step;

CASE Step OF
  0:  IF Start_Edge AND NOT Stop_PB THEN
        Step := 10;
      END_IF;
  10: IF Pressure_um <= 20000.0 THEN
        Step := 20;
      ELSIF Step_Tmr.DN THEN
        Step := 90;
        Fault_Code := 1;
      END_IF;
  20: IF Pressure_um <= 100.0 THEN
        Step := 30;
      ELSIF Step_Tmr.DN THEN
        Step := 90;
        Fault_Code := 2;
      END_IF;
  30: IF Step_Tmr.DN THEN
        Step := 40;
      END_IF;
  40: IF Pressure_um > 150.0 THEN
        Step := 90;
        Fault_Code := 3;
      END_IF;
  90: IF Reset_PB THEN
        Step := 0;
        Fault_Code := 0;
      END_IF;
END_CASE;

// stop from anywhere except a fault
IF Stop_PB AND Step <> 90 THEN
  Step := 0;
END_IF;

// 2 s at or below 1 micron without a break
Ready_Tmr.PRE := 2000;
Ready_Tmr.TimerEnable := (Step = 40) AND (Pressure_um <= 1.0);
TONR(Ready_Tmr);

// outputs from the step
Rough_Pump := (Step >= 10) AND (Step <= 40);
Rough_Valve := (Step = 10) OR (Step = 20);
Blower := (Step >= 20) AND (Step <= 40);
HiVac_Valve := Step = 40;
Vac_Ready := Ready_Tmr.DN;
Fault := Step = 90;
`,
  tests: [
    { name: 'Pump down to ready, then stop', dt: 100, steps: [[2, { Pressure_um: 760000.0 }], [1, { Start_PB: true }], [5, { Start_PB: false }], [10, { Pressure_um: 15000.0 }], [5, { Pressure_um: 80.0 }], [15, {}], [10, { Pressure_um: 0.5 }], [15, {}], [5, { Stop_PB: true }], [5, { Stop_PB: false }]] },
    { name: 'Roughing too slow faults, Stop can\'t clear it', dt: 100, steps: [[2, { Pressure_um: 760000.0 }], [1, { Start_PB: true }], [1, { Start_PB: false }], [150, {}], [100, {}], [5, { Stop_PB: true }], [5, { Stop_PB: false }], [3, { Reset_PB: true }], [3, { Reset_PB: false }]] },
    { name: 'Each step gets its own time', hidden: true, dt: 100, steps: [[2, { Pressure_um: 760000.0 }], [1, { Start_PB: true }], [149, { Start_PB: false }], [1, { Pressure_um: 15000.0 }], [200, {}], [150, {}]] },
    { name: 'Crossover gap, leak trip, held Start', hidden: true, dt: 100, steps: [[2, { Pressure_um: 760000.0 }], [1, { Start_PB: true }], [5, { Start_PB: false, Pressure_um: 15000.0 }], [5, { Pressure_um: 80.0 }], [15, {}], [5, { Pressure_um: 200.0 }], [3, { Start_PB: true }], [3, { Reset_PB: true }], [3, { Reset_PB: false }], [3, { Start_PB: false, Pressure_um: 760000.0 }], [5, { Start_PB: true }]] },
    { name: 'Ready needs 2 s without a break', hidden: true, dt: 100, steps: [[2, { Pressure_um: 760000.0 }], [1, { Start_PB: true }], [6, { Start_PB: false, Pressure_um: 50.0 }], [20, {}], [15, { Pressure_um: 0.5 }], [1, { Pressure_um: 2.0 }], [15, { Pressure_um: 0.5 }], [10, {}], [5, { Pressure_um: 3.0 }]] }]
},
{
  id: 'carton-gap-length', title: 'Carton gap and length check on a photo-eye', diff: 'Medium', topics: ['Timers', 'Edge detection', 'Conveyors', 'Alarms'],
  desc: `<p>Cartons pass a photo-eye on a feed conveyor ahead of a case sealer. The sealer needs the cartons <b>spaced out</b> and <b>not too long</b>. <code>Box_PE</code> is TRUE while a carton blocks the eye.</p>
<ul>
<li><code>Box_Count</code> goes up by 1 each time a carton <b>arrives</b> at the eye (rising edge). A carton sitting on the eye counts once.</li>
<li><code>Long_Box</code> latches on if the eye stays blocked for <b>1.5 s</b> without a break (an overlong carton, two cartons touching, or a jam).</li>
<li><code>Gap_Fault</code> latches on if a carton arrives less than <b>1.0 s</b> after the previous carton cleared the eye. The <b>first carton after power-up</b> has no carton in front of it, so it can never cause a gap fault, however soon it arrives.</li>
<li><code>Reset_PB</code> clears both faults. If the eye is still blocked long enough, <code>Long_Box</code> comes straight back.</li>
<li><code>Line_Stop</code> is on while either fault is latched.</li>
</ul>
<p class="note">Scan time is 100 ms.</p>`,
  tags: [
    { name: 'Box_PE', type: 'BOOL', dir: 'in', d: 'TRUE = eye blocked' },
    { name: 'Reset_PB', type: 'BOOL', dir: 'in', d: 'Fault reset' },
    { name: 'Box_Count', type: 'DINT', dir: 'out', d: 'Cartons seen' },
    { name: 'Long_Box', type: 'BOOL', dir: 'out', d: 'Eye blocked 1.5 s' },
    { name: 'Gap_Fault', type: 'BOOL', dir: 'out', d: 'Gap under 1.0 s' },
    { name: 'Line_Stop', type: 'BOOL', dir: 'out', d: 'Stop the feed conveyor' },
    { name: 'Gap_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, time the eye has been clear' },
    { name: 'Long_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, time the eye has been blocked' },
    { name: 'PE_Prev', type: 'BOOL', dir: 'int', d: 'Box_PE last scan' },
    { name: 'Box_Edge', type: 'BOOL', dir: 'int', d: 'Carton arrived this scan' },
    { name: 'Seen_Box', type: 'BOOL', dir: 'int', d: 'A carton has been seen since power-up' }],
  starter: `Box_Edge := Box_PE AND NOT PE_Prev;\nPE_Prev := Box_PE;\n\nLong_Tmr.PRE := 1500;\nLong_Tmr.TimerEnable := Box_PE;\nTONR(Long_Tmr);\n`,
  hints: ['A gap is the time the eye is clear. A TONR enabled by NOT Box_PE times it, and it resets the scan a carton arrives, so check Gap_Tmr.DN on the arrival edge <b>before</b> calling TONR on that scan.', 'Keep a Seen_Box flag that is set by the first arrival. Only check the gap when Seen_Box was already on, and set it after the check.'],
  solution: `// carton arrival
Box_Edge := Box_PE AND NOT PE_Prev;
PE_Prev := Box_PE;

// reset first, so a fault that is still true latches again below
IF Reset_PB THEN
  Long_Box := FALSE;
  Gap_Fault := FALSE;
END_IF;

// count and check the gap on arrival, using last scan's gap timer
IF Box_Edge THEN
  Box_Count := Box_Count + 1;
  IF Seen_Box AND NOT Gap_Tmr.DN THEN
    Gap_Fault := TRUE;
  END_IF;
  Seen_Box := TRUE;
END_IF;

// time the gap (eye clear) and the carton (eye blocked)
Gap_Tmr.PRE := 1000;
Gap_Tmr.TimerEnable := NOT Box_PE;
TONR(Gap_Tmr);

Long_Tmr.PRE := 1500;
Long_Tmr.TimerEnable := Box_PE;
TONR(Long_Tmr);

IF Long_Tmr.DN THEN
  Long_Box := TRUE;
END_IF;

Line_Stop := Long_Box OR Gap_Fault;
`,
  tests: [
    { name: 'Good cartons, good gaps', dt: 100, steps: [[3, {}], [5, { Box_PE: true }], [15, { Box_PE: false }], [8, { Box_PE: true }], [15, { Box_PE: false }], [6, { Box_PE: true }], [5, { Box_PE: false }]] },
    { name: 'Tight gap trips, reset clears', dt: 100, steps: [[2, {}], [5, { Box_PE: true }], [4, { Box_PE: false }], [3, { Box_PE: true }], [3, { Box_PE: false }], [3, { Reset_PB: true }], [3, { Reset_PB: false }], [15, {}], [5, { Box_PE: true }], [5, { Box_PE: false }]] },
    { name: 'First carton right after power-up', hidden: true, dt: 100, steps: [[3, {}], [4, { Box_PE: true }], [20, { Box_PE: false }], [5, { Box_PE: true }], [5, { Box_PE: false }]] },
    { name: 'Carton on the eye from the first scan', hidden: true, dt: 100, steps: [[4, { Box_PE: true }], [4, { Box_PE: false }], [4, { Box_PE: true }], [4, { Box_PE: false }]] },
    { name: 'Long carton, reset while still blocked', hidden: true, dt: 100, steps: [[2, {}], [20, { Box_PE: true }], [3, { Reset_PB: true }], [3, { Box_PE: false }], [3, { Reset_PB: false }], [15, {}], [10, { Box_PE: true }], [12, { Box_PE: false }]] }]
},
{
  id: 'hourly-production', title: 'Hourly production buckets (24-hour rolling)', diff: 'Hard', topics: ['Arrays', 'Counters', 'Production tracking', 'MOD'],
  desc: `<p>The line HMI shows a bar chart of parts made in each hour of the last day. Keep the counts in <code>Hour_Count</code> (<code>ARRAY[0..23] OF DINT</code>), one bucket per hour of the clock. <code>Clock_Hour</code> is the controller's wall-clock hour (read with GSV), normally 0–23. Each rising edge of <code>Part_PE</code> is one part.</p>
<ul>
<li>A part adds 1 to the bucket of the current hour. <code>Last_Hour</code> holds the last good clock hour and is the current hour.</li>
<li>When the hour moves <b>forward</b>, the new hour's bucket still holds yesterday's count, so clear it before counting into it. If the clock jumps forward several hours (the controller was off, or the clock was corrected), clear <b>every bucket from the one after <code>Last_Hour</code> up to the new hour</b>, wrapping 23 → 0. A part on the same scan as the hour change counts in the new hour.</li>
<li>A move of <b>1 to 12 hours forward</b> (counting round midnight) is a forward move. A bigger move is the clock being <b>set back</b> (for example 2 → 1 at the end of daylight saving): clear nothing, and just carry on counting in the new hour.</li>
<li>If <code>Clock_Hour</code> is outside 0–23, set <code>Clock_Fault</code>, leave <code>Last_Hour</code> alone and keep counting into it. The controller must not fault.</li>
<li><code>Reset_PB</code> clears all 24 buckets.</li>
<li>Every scan: <code>This_Hour</code> is the current hour's count, <code>Last_24h</code> is the total of all 24 buckets and <code>Best_Hour</code> is the hour with the highest count. A tie goes to the <b>lowest</b> hour number, and all zeros gives 0.</li>
</ul>`,
  tags: [
    { name: 'Part_PE', type: 'BOOL', dir: 'in', d: 'Pulses once per part' },
    { name: 'Clock_Hour', type: 'DINT', dir: 'in', d: 'Wall-clock hour 0..23' },
    { name: 'Reset_PB', type: 'BOOL', dir: 'in', d: 'Clear all buckets' },
    { name: 'Hour_Count', type: 'DINT', dim: 24, dir: 'out', d: 'ARRAY[0..23] OF DINT' },
    { name: 'This_Hour', type: 'DINT', dir: 'out', d: 'Parts this hour' },
    { name: 'Last_24h', type: 'DINT', dir: 'out', d: 'Total of all buckets' },
    { name: 'Best_Hour', type: 'DINT', dir: 'out', d: 'Hour with the most parts' },
    { name: 'Clock_Fault', type: 'BOOL', dir: 'out', d: 'Clock_Hour out of range' },
    { name: 'Last_Hour', type: 'DINT', dir: 'int', d: 'Last good clock hour' },
    { name: 'PE_Prev', type: 'BOOL', dir: 'int', d: 'Part_PE last scan' },
    { name: 'Part_Edge', type: 'BOOL', dir: 'int', d: 'Part this scan' },
    { name: 'Steps', type: 'DINT', dir: 'int', d: 'Hours moved forward' },
    { name: 'h', type: 'DINT', dir: 'int', d: 'Bucket index' },
    { name: 'i', type: 'DINT', dir: 'int', d: 'Loop index' }],
  starter: `Part_Edge := Part_PE AND NOT PE_Prev;\nPE_Prev := Part_PE;\n\nClock_Fault := (Clock_Hour < 0) OR (Clock_Hour > 23);\n\n// on an hour change, clear the buckets you move into ...\n`,
  hints: ['Steps := Clock_Hour − Last_Hour, plus 24 if that is negative, is how far forward the clock moved. 23 → 0 gives 1, and 2 → 1 gives 23, which is the set-back case.', 'Clear with FOR i := 1 TO Steps, bucket (Last_Hour + i) MOD 24. For Best_Hour, start at 0 and only move on a strictly greater count.'],
  solution: `// one part per rising edge
Part_Edge := Part_PE AND NOT PE_Prev;
PE_Prev := Part_PE;

// never index the array with a bad clock
Clock_Fault := (Clock_Hour < 0) OR (Clock_Hour > 23);

// hour change: clear every bucket we move into
IF NOT Clock_Fault AND (Clock_Hour <> Last_Hour) THEN
  Steps := Clock_Hour - Last_Hour;
  IF Steps < 0 THEN
    Steps := Steps + 24;
  END_IF;
  IF Steps <= 12 THEN
    FOR i := 1 TO Steps DO
      h := (Last_Hour + i) MOD 24;
      Hour_Count[h] := 0;
    END_FOR;
  END_IF;
  Last_Hour := Clock_Hour;
END_IF;

IF Reset_PB THEN
  FOR i := 0 TO 23 DO
    Hour_Count[i] := 0;
  END_FOR;
END_IF;

IF Part_Edge THEN
  Hour_Count[Last_Hour] := Hour_Count[Last_Hour] + 1;
END_IF;

// totals for the HMI
Last_24h := 0;
Best_Hour := 0;
FOR i := 0 TO 23 DO
  Last_24h := Last_24h + Hour_Count[i];
  IF Hour_Count[i] > Hour_Count[Best_Hour] THEN
    Best_Hour := i;
  END_IF;
END_FOR;
This_Hour := Hour_Count[Last_Hour];
`,
  tests: (() => {
    const P = n => Array.from({ length: n }, () => [[1, { Part_PE: true }], [1, { Part_PE: false }]]).flat();
    const walk = (a, b) => { const s = []; for (let x = a; x !== b; x = (x + 1) % 24) s.push([1, { Clock_Hour: x }]); return s; };
    return [
    { name: 'Counts go into the current hour', steps: [[1, { Clock_Hour: 8 }], ...P(3), [1, { Clock_Hour: 9 }], ...P(2), [1, { Clock_Hour: 10 }], ...P(4)] },
    { name: 'A new day clears yesterday\'s hour', steps: [[1, { Clock_Hour: 22 }], ...P(2), [1, { Clock_Hour: 23 }], ...P(1), [1, { Clock_Hour: 0 }], ...P(3), ...walk(1, 22), [1, { Clock_Hour: 22 }], ...P(1), [1, { Clock_Hour: 23 }]] },
    { name: 'Clock jump clears the skipped hours', hidden: true, steps: [[1, { Clock_Hour: 5 }], ...P(2), [1, { Clock_Hour: 6 }], ...P(3), [1, { Clock_Hour: 7 }], ...P(1), ...walk(8, 4), [1, { Clock_Hour: 4 }], [1, { Clock_Hour: 8 }], ...P(2)] },
    { name: 'Bad clock value, clock set back', hidden: true, steps: [[1, { Clock_Hour: 14 }], ...P(2), [1, { Clock_Hour: 99 }], ...P(1), [1, { Clock_Hour: -1 }], ...P(1), [1, { Clock_Hour: 15 }], ...P(2), [1, { Clock_Hour: 14 }], ...P(1)] },
    { name: 'Ties, reset, part on the hour change', hidden: true, steps: [[1, { Clock_Hour: 20 }], ...P(2), [1, { Clock_Hour: 21 }], ...P(2), [1, { Reset_PB: true }], [1, { Reset_PB: false }], ...P(1), [1, { Clock_Hour: 22, Part_PE: true }], [1, { Part_PE: false }], ...P(1)] }];
  })()
},
{
  id: 'auto-lube-parts', title: 'Auto-lube every N parts with pressure proof', diff: 'Easy', topics: ['Counters', 'Timers', 'Edge detection', 'Maintenance'],
  desc: `<p>A press line greases its slides automatically. Every <code>Lube_Interval</code> parts it runs the grease pump for one shot, and a pressure switch proves that grease actually reached the manifold.</p>
<ul>
<li>Each rising edge of <code>Part_PE</code> adds 1 to <code>Parts_Since</code>. A part eye held on counts once.</li>
<li>When <code>Parts_Since</code> reaches <code>Lube_Interval</code> and no shot is running, start a shot: turn on <code>Lube_Pump</code>, set <code>Parts_Since</code> to 0 and add 1 to <code>Lube_Count</code>. Parts made during a shot count toward the next one.</li>
<li>A shot runs the pump for <b>2 s</b> (use the <code>Lube_Tmr</code> TONR), then turns it off. If the parts for the next shot are already in, the next shot starts right after (give the timer a scan to reset).</li>
<li>If <code>Lube_PS</code> was not on at any moment while the pump ran, latch <code>Lube_Fault</code> when the shot ends (blocked line or empty reservoir). A short blip of pressure is enough. <code>Reset_PB</code> clears the fault. The fault does not stop the lubing.</li>
<li>If <code>Lube_Interval</code> is 0 or less, auto-lube is off: keep counting parts but never start a shot.</li>
</ul><p class="note">Scan time is 100 ms.</p>`,
  tags: [
    { name: 'Part_PE', type: 'BOOL', dir: 'in', d: 'Part made' },
    { name: 'Lube_Interval', type: 'DINT', dir: 'in', d: 'Parts between shots' },
    { name: 'Lube_PS', type: 'BOOL', dir: 'in', d: 'Grease pressure switch' },
    { name: 'Reset_PB', type: 'BOOL', dir: 'in', d: 'Fault reset' },
    { name: 'Lube_Pump', type: 'BOOL', dir: 'out', d: 'Grease pump' },
    { name: 'Parts_Since', type: 'DINT', dir: 'out', d: 'Parts since last shot' },
    { name: 'Lube_Count', type: 'DINT', dir: 'out', d: 'Shots given' },
    { name: 'Lube_Fault', type: 'BOOL', dir: 'out', d: 'No pressure on a shot' },
    { name: 'PE_Prev', type: 'BOOL', dir: 'int', d: 'Part_PE last scan' },
    { name: 'Part_Edge', type: 'BOOL', dir: 'int', d: 'Part this scan' },
    { name: 'PS_Seen', type: 'BOOL', dir: 'int', d: 'Pressure seen this shot' },
    { name: 'Lube_Tmr', type: 'FBD_TIMER', dir: 'int', d: 'TONR, 2 s shot' }],
  starter: `Part_Edge := Part_PE AND NOT PE_Prev;\nPE_Prev := Part_PE;\n\n// count parts, start a shot, time it, check the pressure ...\n`,
  hints: ['Start a shot only when NOT Lube_Pump AND NOT Lube_Tmr.DN AND Lube_Interval > 0 AND Parts_Since >= Lube_Interval. The DN check gives the timer one scan with its enable off, so it resets before the next shot.', 'Clear PS_Seen when a shot starts and set it whenever the pump is on and Lube_PS is on. When the timer is done, turn the pump off and latch the fault if PS_Seen is still FALSE.'],
  solution: `// one count per part
Part_Edge := Part_PE AND NOT PE_Prev;
PE_Prev := Part_PE;
IF Part_Edge THEN
  Parts_Since := Parts_Since + 1;
END_IF;

IF Reset_PB THEN
  Lube_Fault := FALSE;
END_IF;

// start a shot (the DN check lets the timer reset between shots)
IF NOT Lube_Pump AND NOT Lube_Tmr.DN AND (Lube_Interval > 0) AND (Parts_Since >= Lube_Interval) THEN
  Lube_Pump := TRUE;
  Parts_Since := 0;
  Lube_Count := Lube_Count + 1;
  PS_Seen := FALSE;
END_IF;

// remember any pressure during the shot
IF Lube_Pump AND Lube_PS THEN
  PS_Seen := TRUE;
END_IF;

Lube_Tmr.PRE := 2000;
Lube_Tmr.TimerEnable := Lube_Pump;
TONR(Lube_Tmr);

// end of shot
IF Lube_Tmr.DN THEN
  Lube_Pump := FALSE;
  IF NOT PS_Seen THEN
    Lube_Fault := TRUE;
  END_IF;
END_IF;
`,
  tests: (() => {
    const P = n => Array.from({ length: n }, () => [[1, { Part_PE: true }], [1, { Part_PE: false }]]).flat();
    return [
    { name: 'Shot every 3 parts, pressure proves', dt: 100, steps: [[2, { Lube_Interval: 3 }], ...P(2), [3, {}], [1, { Part_PE: true }], [1, { Part_PE: false }], [5, { Lube_PS: true }], [8, { Lube_PS: false }], [10, {}], ...P(3), [5, { Lube_PS: true }], [20, { Lube_PS: false }]] },
    { name: 'No pressure latches the fault, reset clears it', dt: 100, steps: [[2, { Lube_Interval: 2 }], ...P(2), [10, {}], [15, {}], [3, { Reset_PB: true }], [3, { Reset_PB: false }]] },
    { name: 'Part eye held on', hidden: true, dt: 100, steps: [[2, { Lube_Interval: 3 }], [10, { Part_PE: true }], [3, { Part_PE: false }], [10, { Part_PE: true }], [3, { Part_PE: false }]] },
    { name: 'Interval 0 turns auto-lube off', hidden: true, dt: 100, steps: [[3, {}], ...P(4), [5, {}], [2, { Lube_Interval: -1 }], ...P(2), [5, {}]] },
    { name: 'Pressure blip, parts during a shot', hidden: true, dt: 100, steps: [[2, { Lube_Interval: 3 }], ...P(3), [4, {}], [2, { Lube_PS: true }], [2, { Lube_PS: false }], ...P(2), [2, {}], [10, {}], ...P(1), [10, {}]] },
    { name: 'Next shot due as one ends', hidden: true, dt: 100, steps: [[2, { Lube_Interval: 2, Lube_PS: true }], ...P(2), [3, {}], ...P(2), [20, {}], [8, {}], [15, {}]] }];
  })()
},
{
  id: 'analog-spike-reject', title: 'Analog spike rejection (hold up to 2 scans)', diff: 'Medium', topics: ['Analog', 'Filtering', 'ABS'],
  desc: `<p>A furnace thermocouple sometimes throws a one- or two-scan spike when a nearby contactor switches. A lag filter would smear the spike into the PV, so instead reject it: hold the last good value while a reading jumps too far, but accept the new value if the jump lasts, because then it is a real change.</p>
<ul>
<li>On the first scan (<code>Init_Done</code> FALSE) set <code>Filtered_PV</code> to <code>Raw_PV</code>.</li>
<li>If <code>Raw_PV</code> is within <code>Max_Step</code> of <code>Filtered_PV</code> (the last <b>accepted</b> value, up or down, exactly <code>Max_Step</code> counts as within), accept it: <code>Filtered_PV := Raw_PV</code>.</li>
<li>If it is further away, hold <code>Filtered_PV</code> and add 1 to <code>Hold_Scans</code>. On the <b>3rd scan in a row</b> that is too far away, accept <code>Raw_PV</code> after all.</li>
<li>If the reading comes back within <code>Max_Step</code> after 1 or 2 held scans, that was a spike: add 1 to <code>Spike_Count</code>. Any accepted value sets <code>Hold_Scans</code> back to 0.</li>
<li><code>Spike_Active</code> is TRUE on the scans where the value is being held.</li>
</ul>`,
  tags: [
    { name: 'Raw_PV', type: 'REAL', dir: 'in', d: 'Raw temperature' },
    { name: 'Max_Step', type: 'REAL', dir: 'in', d: 'Largest believable change per scan' },
    { name: 'Filtered_PV', type: 'REAL', dir: 'out', d: 'Spike-free value' },
    { name: 'Spike_Active', type: 'BOOL', dir: 'out', d: 'Holding this scan' },
    { name: 'Spike_Count', type: 'DINT', dir: 'out', d: 'Spikes rejected' },
    { name: 'Hold_Scans', type: 'DINT', dir: 'int', d: 'Scans in a row too far away' },
    { name: 'Init_Done', type: 'BOOL', dir: 'int', d: 'First scan done' }],
  starter: `IF NOT Init_Done THEN\n  Filtered_PV := Raw_PV;\n  Init_Done := TRUE;\nEND_IF;\n\n// compare with the last accepted value ...\n`,
  hints: ['Compare Raw_PV with Filtered_PV, not with last scan\'s Raw_PV. Otherwise a two-scan spike looks like a steady reading on its second scan.', 'ABS(Raw_PV − Filtered_PV) <= Max_Step covers both directions. In that branch, Hold_Scans > 0 means the reading just came back from a spike; count it before you zero Hold_Scans.'],
  solution: `// start from the first reading
IF NOT Init_Done THEN
  Filtered_PV := Raw_PV;
  Init_Done := TRUE;
END_IF;

IF ABS(Raw_PV - Filtered_PV) <= Max_Step THEN
  // believable: accept, and count a spike we just rode out
  IF Hold_Scans > 0 THEN
    Spike_Count := Spike_Count + 1;
  END_IF;
  Filtered_PV := Raw_PV;
  Hold_Scans := 0;
ELSE
  // too far: hold, unless it has lasted 3 scans
  Hold_Scans := Hold_Scans + 1;
  IF Hold_Scans >= 3 THEN
    Filtered_PV := Raw_PV;
    Hold_Scans := 0;
  END_IF;
END_IF;

Spike_Active := Hold_Scans > 0;
`,
  tests: [
    { name: 'One-scan spike, then a real step', steps: [[3, { Raw_PV: 500.0, Max_Step: 10.0 }], [1, { Raw_PV: 900.0 }], [1, { Raw_PV: 502.0 }], [1, { Raw_PV: 504.0 }], [1, { Raw_PV: 560.0 }], [1, {}], [1, {}], [1, {}], [1, { Raw_PV: 565.0 }]] },
    { name: 'Steady ramp is never held', steps: [[2, { Raw_PV: 100.0, Max_Step: 10.0 }], [1, { Raw_PV: 108.0 }], [1, { Raw_PV: 116.0 }], [1, { Raw_PV: 124.0 }], [1, { Raw_PV: 132.0 }], [1, { Raw_PV: 140.0 }]] },
    { name: 'Two-scan spike', hidden: true, steps: [[3, { Raw_PV: 500.0, Max_Step: 10.0 }], [1, { Raw_PV: 900.0 }], [1, {}], [1, { Raw_PV: 501.0 }], [2, {}]] },
    { name: 'Isolated spikes, down and up', hidden: true, steps: [[2, { Raw_PV: 300.0, Max_Step: 5.0 }], [1, { Raw_PV: 0.0 }], [1, { Raw_PV: 300.0 }], [1, { Raw_PV: 700.0 }], [1, { Raw_PV: 301.0 }], [1, { Raw_PV: -50.0 }], [1, { Raw_PV: 302.0 }], [1, { Raw_PV: 307.0 }], [1, { Raw_PV: 312.0 }], [1, { Raw_PV: 312.0 }]] },
    { name: 'First scan far from zero', hidden: true, steps: [[1, { Raw_PV: 1200.0, Max_Step: 20.0 }], [1, {}], [1, { Raw_PV: 1220.0 }], [1, { Raw_PV: 1100.0 }], [1, { Raw_PV: 1100.0 }], [1, { Raw_PV: 1100.0 }], [1, { Raw_PV: 1095.0 }]] }]
}


];

PROBLEMS.push(...NEW);
})();
