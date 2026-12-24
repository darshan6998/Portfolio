(function () {
const LADDER = {
'recipe-selector': {
  sol: `MOV(0,Sel_Num);\nXIC(Sel_1) XIO(Sel_2) XIO(Sel_3) MOV(1,Sel_Num);\nXIC(Sel_2) XIO(Sel_1) XIO(Sel_3) MOV(2,Sel_Num);\nXIC(Sel_3) XIO(Sel_1) XIO(Sel_2) MOV(3,Sel_Num);\nEQU(Sel_Num,0) OTE(Sel_Fault);\nXIO(Cycle_Active) NEQ(Sel_Num,0) MOV(Sel_Num,Recipe_No);\nEQU(Recipe_No,1) BST MOV(850.0,Temp_SP) NXB MOV(30,Soak_Min) BND;\nEQU(Recipe_No,2) BST MOV(200.0,Temp_SP) NXB MOV(120,Soak_Min) BND;\nEQU(Recipe_No,3) BST MOV(700.0,Temp_SP) NXB MOV(240,Soak_Min) BND;\nXIC(Cycle_Active) NEQ(Sel_Num,0) NEQ(Sel_Num,Recipe_No) OTE(Sel_Mismatch);`,
  how: ['Rung 0 clears Sel_Num every scan and rungs 1–3 overwrite it only when exactly one contact is made, so any bad combination leaves 0. Rung 4 turns that 0 into the fault.', 'Rung 5 is the only place Recipe_No is written, and it needs XIO(Cycle_Active) and a good knob. When it is false the MOV does nothing and the old recipe stays.', 'Rungs 6–8 load the setpoints from Recipe_No with a parallel branch of two MOVs each. They run every scan, but Recipe_No only changes in rung 5, so the setpoints change only when a recipe is loaded. Rung 9 is the mid-cycle warning.']
},
'frozen-transmitter': {
  sol: `XIO(Running) MOV(PV,Ref_PV);\nXIC(Running) CPT(Diff,ABS(PV-Ref_PV));\nXIC(Running) GRT(Diff,0.5) OTE(Moved);\nXIC(Moved) MOV(PV,Ref_PV);\nXIC(Running) XIO(Moved) TON(Frz_Tmr,10000,0);\nXIC(Ack_PB) XIO(Frz_Tmr.DN) OTU(Frozen_Alarm);\nXIC(Frz_Tmr.DN) XIO(Frozen_Alarm) BST OTL(Frozen_Alarm) NXB ADD(Frozen_Count,1,Frozen_Count) BND;`,
  how: ['Rung 0 makes Ref_PV follow PV while stopped. Rungs 1 and 2 measure the distance from the reference with CPT and ABS and set Moved when it is over 0.5. Rung 3 takes a new reference only on a move.', 'Rung 4 is the stillness timer. XIO(Moved) drops the rung for the one scan the signal moves, which resets the TON, and XIC(Running) holds it at zero while stopped.', 'Rung 5 acknowledges only while the timer is not done. Rung 6 latches and counts in one output branch, and XIO(Frozen_Alarm) makes that true for a single scan per latch.']
},
'mov-travel-timeout': {
  sol: `XIC(Reset_PB) OTU(Travel_Fault);\nXIC(Open_PB) XIO(Close_PB) XIO(Close_Out) XIO(Open_LS) XIO(Travel_Fault) OTL(Open_Out);\nXIC(Close_PB) XIO(Open_PB) XIO(Open_Out) XIO(Closed_LS) XIO(Travel_Fault) OTL(Close_Out);\nBST XIC(Stop_PB) NXB XIC(Open_LS) BND OTU(Open_Out);\nBST XIC(Stop_PB) NXB XIC(Closed_LS) BND OTU(Close_Out);\nBST XIC(Open_Out) NXB XIC(Close_Out) BND TON(Travel_Tmr,8000,0);\nXIC(Travel_Tmr.DN) BST OTL(Travel_Fault) NXB OTU(Open_Out) NXB OTU(Close_Out) BND;\nMOV(0,Valve_Pos);\nXIC(Closed_LS) XIO(Open_LS) MOV(1,Valve_Pos);\nXIC(Open_LS) XIO(Closed_LS) MOV(2,Valve_Pos);\nXIC(Open_LS) XIC(Closed_LS) MOV(3,Valve_Pos);`,
  how: ['Rungs 1 and 2 OTL each contactor on a press, with the start checks in series: XIO of the other button, XIO of the other output (the reversing interlock), XIO of its own limit and XIO Travel_Fault.', 'Rungs 3 and 4 OTU them on Stop or at the limit. They come after the OTL rungs, so a stop wins on the same scan.', 'Rung 5 is a TON fed by either output, so it resets between strokes. Rung 6 latches the fault and unlatches both outputs in one output branch. Rungs 7–10 write a default 0 to Valve_Pos and overwrite it; each MOV rung checks both switches, so only one fires.']
},
'star-delta-starter': {
  sol: `XIC(Reset_PB) OTU(Transfer_Fault);\nBST XIC(Start_PB) NXB XIC(Run_Latch) BND XIO(Stop_PB) XIC(OL_OK) XIO(Transfer_Fault) OTE(Run_Latch);\nXIC(Run_Latch) TON(Star_Tmr,5000,0);\nXIC(Star_Tmr.DN) TON(Gap_Tmr,500,0);\nXIC(Gap_Tmr.DN) XIC(Star_Aux) BST OTL(Transfer_Fault) NXB OTU(Run_Latch) BND;\nXIC(Run_Latch) OTE(Main_K);\nXIC(Run_Latch) XIO(Star_Tmr.DN) OTE(Star_K);\nXIC(Run_Latch) XIC(Gap_Tmr.DN) OTE(Delta_K);`,
  how: ['Rung 0 is the reset and rung 1 the seal-in, with Stop, the overload and the fault in series after the start / seal branch so any of them drops the run.', 'Rungs 2 and 3 chain two TONs: the star timer runs while the motor runs, and the dead-time timer runs once the star timer is done. Both reset the scan Run_Latch drops.', 'Rung 4 is the weld check. Its output branch latches the fault and unlatches Run_Latch on the same scan, before the output rungs, so Delta_K never closes. Rungs 5–7 decode the contactors: XIO(Star_Tmr.DN) for star, XIC(Gap_Tmr.DN) for delta.']
},
'jog-run-control': {
  sol: `XIO(Stop_PB) XIO(Overload_Trip) XIC(Guard_Closed) OTE(Permissive);\nBST XIC(Start_PB) NXB XIC(Run_Latch) BND XIC(Permissive) OTE(Run_Latch);\nXIC(Jog_PB) XIC(Permissive) XIO(Run_Latch) OTE(Jog_Active);\nBST XIC(Run_Latch) NXB XIC(Jog_Active) BND OTE(Motor_Run);`,
  how: ['Rung 0 puts every stop condition in series into one Permissive bit, so the run and jog rungs share the same interlocks.', 'Rung 1 is the seal-in, and the seal contact is XIC(Run_Latch), the control relay. The jog button is nowhere on this rung, which is why a jog can never turn into a run.', 'Rung 2 has no seal contact at all, so Jog_Active drops the scan Jog_PB is released. XIO(Run_Latch) ignores jog while running. Rung 3 ORs the two into the contactor.']
},
'trapezoid-move': {
  sol: `XIC(Move_Cmd) ONS(Move_Prev) XIO(In_Motion) XIO(Halt) BST MOV(Target_Pos,Goal) NXB OTU(Done) NXB OTU(Stopping) NXB GRT(Goal,Cmd_Pos) MOV(1.0,Dir) OTL(In_Motion) NXB LES(Goal,Cmd_Pos) MOV(-1.0,Dir) OTL(In_Motion) NXB EQU(Goal,Cmd_Pos) OTL(Done) BND;\nXIC(In_Motion) XIC(Halt) OTL(Stopping);\nXIC(In_Motion) BST CPT(Remaining,(Goal-Cmd_Pos)*Dir) NXB DIV(Accel,10.0,dV) BND;\nXIC(In_Motion) BST XIC(Stopping) NXB CMP(Remaining <= Speed*Speed/(2.0*Accel)) BND OTE(Braking);\nXIC(In_Motion) XIC(Braking) SUB(Speed,dV,Speed);\nXIC(In_Motion) XIO(Braking) BST ADD(Speed,dV,Speed) NXB GRT(Speed,Max_Vel) MOV(Max_Vel,Speed) BND;\nXIC(In_Motion) XIC(Stopping) LEQ(Speed,0.0) BST MOV(0.0,Speed) NXB OTU(In_Motion) BND;\nXIC(In_Motion) BST LES(Speed,dV) MOV(dV,Speed) NXB DIV(Speed,10.0,Step) BND;\nXIC(In_Motion) GEQ(Step,Remaining) BST MOV(Goal,Cmd_Pos) NXB MOV(0.0,Speed) NXB OTU(In_Motion) NXB OTL(Done) BND;\nXIC(In_Motion) CPT(Cmd_Pos,Cmd_Pos+Dir*Step);\nCPT(Cmd_Vel,Dir*Speed);`,
  how: ['Rung 0 is the start. The ONS storage bit follows Move_Cmd, and XIO(In_Motion) and XIO(Halt) refuse an edge during a move or while halted. Its branches latch the goal, then pick the direction with GRT, LES or EQU.', 'Rungs 2–5 are the profile. The CMP on rung 3 is the stopping-distance test, in parallel with XIC(Stopping), and rungs 4 and 5 are the IF / ELSE: SUB when braking, ADD and a GRT clamp when not.', 'Rung 6 ends a halted move. It unlatches In_Motion, so every rung below it, all gated by XIC(In_Motion), is skipped on that scan, which is the ELSE in the ST.', 'Rung 8 is the arrival: when the step would reach the goal it copies Goal itself into Cmd_Pos and unlatches In_Motion, so rung 9, the normal step, does not run on that scan.']
},
'hopper-level-switches': {
  sol: `BST XIC(LS_Mid) XIO(LS_Low) NXB XIC(LS_High) XIO(LS_Mid) BND OTE(Illogical);\nXIC(Illogical) OTL(Sensor_Fault);\nXIC(Reset_PB) XIO(Illogical) OTU(Sensor_Fault);\nMOV(0,Level_Code);\nXIC(LS_Low) MOV(1,Level_Code);\nXIC(LS_Mid) MOV(2,Level_Code);\nXIC(LS_High) MOV(3,Level_Code);\nXIC(Illogical) MOV(-1,Level_Code);\nXIC(Auto) XIO(Sensor_Fault) BST XIO(LS_Low) NXB XIC(Fill_Valve) BND XIO(LS_High) OTE(Fill_Valve);`,
  how: ['Rung 0 is the illogical check: two parallel branches, each a higher switch covered (XIC) with the one below it dry (XIO).', 'Rungs 1 and 2 latch and unlatch the fault. XIO(Illogical) on the reset rung is what refuses a reset while the switches still disagree.', 'Rungs 3–7 build Level_Code by overwriting: the later MOVs win, so the highest covered switch sets the code and the illogical rung, last of all, forces -1.', 'The last rung is the seal-in: XIO(LS_Low) in parallel with XIC(Fill_Valve), then XIO(LS_High) to stop at the top, with Auto and no fault in series in front.']
},
'screw-jam-amps': {
  sol: `GRT(FLA,0.0) CPT(Load_Pct,Motor_Amps/FLA*100.0);\nLEQ(FLA,0.0) MOV(0.0,Load_Pct);\nXIC(Reset_PB) XIO(Run_Cmd) OTU(Jam_Trip);\nXIC(Run_Cmd) XIO(Jam_Trip) OTE(Motor_Run);\nXIC(Motor_Run) TON(Inrush_Tmr,2000,0);\nXIC(Inrush_Tmr.DN) GEQ(Load_Pct,150.0) TON(Jam_Tmr,1500,0);\nXIC(Jam_Tmr.DN) OTL(Jam_Trip);\nXIC(Inrush_Tmr.DN) GEQ(Load_Pct,110.0) OTE(High_Amps_Warn);`,
  how: ['Rungs 0 and 1 are the IF / ELSE for the load: GRT guards the CPT so a blank FLA never divides by zero, and LEQ writes 0.0 in the other case.', 'Rung 2 is the reset with XIO(Run_Cmd) in series, so it is refused while the run command is on. Rung 3 is the motor, and rung 4 the blanking TON, enabled by the motor itself, so it resets on every stop.', 'Rung 5 is the jam TON. Both conditions are contacts on its rung, so the timer resets as soon as either one drops: a spike that falls back below 150 % starts again from zero. Its DN latches the trip on rung 6.']
},
'cip-sequence': {
  sol: `XIC(Start_PB) ONS(Start_Prev) EQU(Step,0) XIO(CIP_Fault) BST OTU(CIP_Done) NXB MOV(10,Step) BND;\nXIC(Reset_PB) OTU(CIP_Fault);\nEQU(Step,10) TON(Rinse_Tmr,3000,0);\nEQU(Step,30) TON(Hold_Tmr,4000,0);\nEQU(Step,40) TON(Final_Tmr,3000,0);\nEQU(Step,50) TON(Drain_Tmr,2000,0);\nGEQ(Step,10) LEQ(Step,40) XIO(Flow_OK) TON(Flow_Tmr,1000,0);\nEQU(Step,50) XIC(Drain_Tmr.DN) BST MOV(0,Step) NXB OTL(CIP_Done) BND;\nEQU(Step,40) XIC(Final_Tmr.DN) MOV(50,Step);\nEQU(Step,30) BST LES(Return_Temp,70.0) MOV(20,Step) NXB GEQ(Return_Temp,70.0) XIC(Hold_Tmr.DN) MOV(40,Step) BND;\nEQU(Step,20) GEQ(Return_Temp,75.0) MOV(30,Step);\nEQU(Step,10) XIC(Rinse_Tmr.DN) MOV(20,Step);\nXIC(Flow_Tmr.DN) BST OTL(CIP_Fault) NXB MOV(0,Step) BND;\nXIC(Stop_PB) MOV(0,Step);\nGEQ(Step,10) LEQ(Step,40) OTE(Supply_Pump);\nBST EQU(Step,10) NXB EQU(Step,40) BND OTE(Rinse_Valve);\nBST EQU(Step,20) NXB EQU(Step,30) BND OTE(Caustic_Valve);\nBST EQU(Step,20) NXB EQU(Step,30) LES(Return_Temp,78.0) BND OTE(Heater);\nEQU(Step,50) OTE(Drain_Valve);`,
  how: ['Ladder has no CASE, so each step is a rung that starts with EQU(Step,n). The step rungs are in reverse order (50 down to 10), so a MOV to a higher step lands on a rung that has already run this scan. That keeps it to one step per scan. The only backward move, 30 → 20, is safe because step 20 needs 75 °C and the move happens below 70 °C.', 'Each TON is enabled by EQU of its own step, so it resets as soon as the step changes. Going 30 → 20 → 30 restarts the hold with no extra logic.', 'The step 30 rung has two branches: the cold check, and GEQ 70 with the hold DN. The GEQ keeps the second branch from firing on the same scan as the first.', 'The fault and stop rungs come after the step rungs, and every output is an OTE worked out last from Step alone, so the valves and pump drop on the same scan as a fault or stop.']
},
'tool-life-counter': {
  sol: `XIC(Die_Change_PB) MOV(0,Stroke_Count);\nXIC(Press_Cycle) ONS(Cycle_Prev) BST ADD(Stroke_Count,1,Stroke_Count) NXB ADD(Total_Strokes,1,Total_Strokes) BND;\nSUB(Die_Life,Stroke_Count,Remaining);\nLES(Remaining,0) MOV(0,Remaining);\nGRT(Die_Life,0) GEQ(Stroke_Count,Die_Life) OTE(Die_Expired);\nGRT(Die_Life,0) XIO(Die_Expired) LEQ(Remaining,Warn_Strokes) OTE(Die_Warn);\nXIO(Die_Expired) OTE(Press_Permit);`,
  how: ['Rung 1 counts with an ONS. Its storage bit, Cycle_Prev, follows Press_Cycle every scan, so the ADDs run on one scan per stroke. Both counts go up in parallel branches.', 'Rung 2 always runs the SUB, and rung 3 clamps a negative result with LES and MOV, because ladder has no MAX either.', 'Rungs 4 and 5 are series contacts: GRT 0 guards an unset limit, and GEQ (not EQU) still expires the die when the limit is lowered. The warning rung comes after the expired rung, so its XIO sees this scan\'s value.']
},
'fuel-air-cross-limit': {
  sol: `MOV(Firing_Demand,Dem);\nGRT(Dem,100.0) MOV(100.0,Dem);\nLES(Dem,0.0) MOV(0.0,Dem);\nLES(Air_Ratio,0.5) OTE(Ratio_Fault);\nMOV(0.0,Fuel_SP);\nMOV(0.0,Air_SP);\nXIC(Burner_On) XIC(Ratio_Fault) MOV(100.0,Air_SP);\nXIC(Burner_On) XIO(Ratio_Fault) BST MOV(Dem,Air_Base) NXB GRT(Fuel_PV,Air_Base) MOV(Fuel_PV,Air_Base) NXB MUL(Air_Base,Air_Ratio,Air_SP) NXB GRT(Air_SP,100.0) MOV(100.0,Air_SP) BND;\nXIC(Burner_On) XIO(Ratio_Fault) BST DIV(Air_PV,Air_Ratio,Fuel_Max) NXB MOV(Dem,Fuel_SP) NXB LES(Fuel_Max,Dem) MOV(Fuel_Max,Fuel_SP) NXB LES(Fuel_SP,0.0) MOV(0.0,Fuel_SP) BND;\nXIC(Burner_On) XIO(Ratio_Fault) LES(Fuel_Max,Dem) OTE(Fuel_Limited);`,
  how: ['Rungs 0–2 clamp the demand into Dem, and rungs 4 and 5 zero both setpoints every scan. A MOV only writes while its rung is true, so this is the burner-off state, and the rungs below overwrite it when the burner is on.', 'Rung 7 is the air side. Its branches run top to bottom: start from Dem, swap in Fuel_PV if it is larger, multiply by the ratio, then clamp at 100.', 'Rung 8 is the fuel side, built the same way: Fuel_SP starts at Dem and is pulled down to Fuel_Max when the air cannot burn that much. XIO(Ratio_Fault) on the rung means the DIV never runs with a bad ratio.', 'The last rung is an OTE, so Fuel_Limited drops whenever the burner is off or the ratio is bad, even though Fuel_Max keeps its old value.']
},
'agitator-interval': {
  sol: `BST XIO(Enable) NXB XIC(Motor_Fault) BND OTU(Resting);\nMOV(Run_Time,Run_Tmr.PRE);\nXIC(Enable) XIO(Motor_Fault) XIO(Resting) TON(Run_Tmr,2000,0);\nXIC(Run_Tmr.DN) BST OTL(Resting) NXB ADD(Cycle_Count,1,Cycle_Count) BND;\nMOV(Rest_Time,Rest_Tmr.PRE);\nXIC(Enable) XIO(Motor_Fault) XIC(Resting) TON(Rest_Tmr,1000,0);\nXIC(Rest_Tmr.DN) OTU(Resting);\nXIC(Enable) XIO(Motor_Fault) XIO(Resting) OTE(Agitator_Run);`,
  how: ['Rung 0 is the stop: XIO(Enable) in parallel with XIC(Motor_Fault) is an OR, and it unlatches Resting so the next start begins with a run.', 'A TON preset has to be a constant, so a MOV into .PRE just before each TON rung loads the operator\'s time every scan. Each TON rung carries the phase contact (XIO or XIC Resting), so the timer resets as soon as its phase ends.', 'Rung 3 latches Resting and counts on the one scan Run_Tmr.DN is on; rung 6 unlatches it when the rest is done. The motor OTE comes last so it sees this scan\'s phase.']
},
'case-packer-count': {
  sol: `XIC(Pallet_Clear_PB) BST MOV(0,Case_Count) NXB OTU(Pallet_Full) BND;\nXIC(Part_Eye) ONS(Eye_Prev) ADD(Parts_In_Case,1,Parts_In_Case);\nGEQ(Parts_In_Case,Parts_Per_Case) GRT(Parts_Per_Case,0) XIO(Pallet_Full) OTE(Case_Done);\nXIC(Case_Done) BST MOV(0,Parts_In_Case) NXB ADD(Case_Count,1,Case_Count) NXB ADD(Total_Cases,1,Total_Cases) BND;\nXIC(Case_Done) GEQ(Case_Count,Cases_Per_Pallet) OTL(Pallet_Full);\nXIC(Run_Cmd) XIO(Pallet_Full) OTE(Infeed_Run);`,
  how: ['Rung 0 is the pallet clear, first so a waiting case can close on the same scan. Rung 1 counts with an ONS, whose storage bit tracks the eye every scan.', 'Rung 2 makes Case_Done with an OTE, so it is on for exactly the scan the conditions are true: GEQ (not EQU) for the recipe change, GRT 0 for a zero recipe, XIO of the full pallet.', 'Rung 3 resets the case and bumps both counts in parallel branches. Rung 4 checks the pallet on the same pulse, after Case_Count has gone up, and the infeed OTE comes last.']
},
'fill-preact-learn': {
  sol: `XIC(Start_PB) ONS(Start_Prev) EQU(Step,0) BST OTU(Fill_Done) NXB MOV(10,Step) BND;\nEQU(Step,30) TON(Settle_Tmr,2000,0);\nEQU(Step,30) XIC(Settle_Tmr.DN) BST CPT(Last_Error,Weight-Target) NXB CPT(Preact,Preact+0.5*Last_Error) NXB GRT(Preact,Max_Preact) MOV(Max_Preact,Preact) NXB LES(Preact,0.0) MOV(0.0,Preact) NXB ADD(Fill_Count,1,Fill_Count) NXB OTL(Fill_Done) NXB MOV(0,Step) BND;\nEQU(Step,20) CMP(Weight >= Target - Preact) MOV(30,Step);\nEQU(Step,10) CMP(Weight >= Target - Slow_Band) MOV(20,Step);\nXIC(Abort_PB) MOV(0,Step);\nEQU(Step,10) OTE(Fast_Gate);\nBST EQU(Step,10) NXB EQU(Step,20) BND OTE(Slow_Gate);`,
  how: ['Ladder has no CASE, so each step is a rung that starts with EQU(Step,n). Rungs run top to bottom in one scan, so the step rungs are in reverse order (30, then 20, then 10). A MOV to the next step lands on a rung that has already run, which keeps it to one step per scan.', 'The learning rung runs its branches in order, so the CPT for Preact sees the new Last_Error, and the GRT/LES clamps in the branches below see the new Preact.', 'The TON is enabled by EQU(Step,30) and resets whenever the fill is not settling. Abort is a plain MOV(0,Step) after the step rungs, and the gate OTEs come last so they see this scan\'s step.']
},
'furnace-door-interlock': {
  sol: `XIC(Door_Open_LS) XIC(Door_Closed_LS) OTE(Door_Fault);\nXIO(Burner_On) LES(Furnace_Temp,400.0) OTE(Door_Permit);\nXIC(Open_PB) XIO(Close_PB) XIC(Door_Permit) XIO(Door_Open_LS) XIO(Door_Fault) OTE(Open_Sol);\nXIC(Close_PB) XIO(Open_PB) XIO(Door_Closed_LS) XIO(Door_Fault) OTE(Close_Sol);\nXIC(Door_Closed_LS) XIO(Door_Fault) OTE(Heat_Permit);`,
  how: ['Interlocks are what ladder was made for: every condition is a contact in series, and the rung reads like the spec.', 'Rung 1 uses LES for the strict "below 400". Rungs 2 and 3 each carry XIO of the other button and XIO of their own end limit.', 'Door_Fault is worked out on rung 0, so the rungs below it see this scan\'s value.']
},
'auto-restart-attempts': {
  sol: `XIC(Motor_Run) TON(Good_Tmr,10000,0);\nXIC(Good_Tmr.DN) MOV(0,Attempts);\nXIC(Fault) ONS(Fault_Prev) XIO(Lockout) OTL(Tripped) ADD(Attempts,1,Attempts) GEQ(Attempts,3) OTL(Lockout);\nXIC(Tripped) XIO(Fault) XIO(Lockout) TON(Restart_Tmr,5000,0);\nXIC(Restart_Tmr.DN) OTU(Tripped);\nXIC(Reset_PB) XIO(Fault) BST OTU(Lockout) NXB OTU(Tripped) NXB MOV(0,Attempts) BND;\nXIC(Run_Cmd) XIO(Fault) XIO(Tripped) XIO(Lockout) OTE(Motor_Run);\nXIC(Tripped) XIO(Lockout) OTE(Restart_Wait);`,
  how: ['Rungs 0–1 are the good-run timer. They come first, so a trip on the same scan the timer is done still counts as attempt 1. Rung 2: ONS gives one scan per fault. It sits before XIO(Lockout) so its storage bit tracks the fault even while locked out. Output instructions can sit in series in Logix, so OTL, ADD and then GEQ → OTL(Lockout) all run on that one scan.', 'Rungs 3–4: the TON times only while tripped with the fault clear, and its DN unlatches Tripped. A fault drops the rung and resets the TON.', 'Rung 5 is the operator reset. The motor and Restart_Wait OTEs come last so they see every latch updated this scan.']
},
'conveyor-prestart-horn': {
  sol: `XIC(Start_PB) ONS(Start_Prev) OTE(Start_Edge);\nBST XIO(EStop_OK) NXB XIC(Stop_PB) BND BST OTU(Warning) NXB OTU(Conveyor_Run) BND;\nXIC(EStop_OK) XIO(Stop_PB) XIC(Start_Edge) XIO(Conveyor_Run) OTL(Warning);\nXIC(Warning) TON(Warn_Tmr,3000,0);\nXIC(Warn_Tmr.DN) BST OTU(Warning) NXB OTL(Conveyor_Run) BND;\nXIC(Warning) OTE(Horn);`,
  how: ['Rung 0 turns each press into a one-scan Start_Edge with an ONS, so a held button only counts once.', 'Rung 1 is the cancel: XIO E-stop in parallel with XIC Stop (an OR) unlatches both Warning and the belt. Rung 2 latches Warning only with the line OK, a fresh press and the belt stopped.', 'Rung 3 times the warning with a TON, which resets whenever Warning drops. Rung 4 unlatches Warning and latches the belt on DN, and rung 5 sounds the horn from Warning.']
},
'belt-slip-watchdog': {
  sol: `XIC(Motor_Out) TON(Start_Tmr,3000,0);\nXIC(Speed_Prox) ONS(Prox_Prev) OTE(Pulse_Edge);\nXIC(Motor_Out) XIO(Pulse_Edge) TON(Pulse_Tmr,1000,0);\nXIC(Start_Tmr.DN) XIC(Pulse_Tmr.DN) OTL(Belt_Slip);\nXIC(Reset_PB) XIO(Run_Cmd) OTU(Belt_Slip);\nXIC(Run_Cmd) XIO(Belt_Slip) OTE(Motor_Out);`,
  how: ['ONS turns each rising edge of the prox into a one-scan Pulse_Edge. An XIO of that bit in the watchdog rung makes the TON rung false for one scan, which resets it.', 'OTL latches the trip when both timers are done. The OTU rung has XIO(Run_Cmd) in series, so the reset only works with the run request off.', 'The motor rung comes last, after the trip and reset rungs, so the starter drops on the same scan the trip latches. The timer rungs read last scan\'s Motor_Out, which is one scan of lag and never shows at the checkpoints.']
},
'motor-seal-in': {
  sol: `BST XIC(Start_PB) NXB XIC(Motor_Run) BND XIO(Stop_PB) XIO(Overload_Trip) OTE(Motor_Run);`,
  how: ['The classic seal-in rung: Start in parallel with a contact of the motor\'s own output, so it holds itself on once started.', 'Stop and Overload are XIO contacts in series after the branch, so either one breaks the rung no matter what the branch is doing.']
},
'part-counter': {
  sol: `XIC(Reset_Count) MOV(0,Part_Count);\nXIC(Part_Sensor) ONS(Sensor_Prev) XIO(Reset_Count) ADD(Part_Count,1,Part_Count);`,
  how: ['ONS passes power for exactly one scan when the rung before it goes true. Its storage bit remembers last scan\'s state.', 'The ONS comes before the Reset contact, so its storage bit keeps tracking the sensor even while Reset is held. Otherwise, releasing Reset with a part in front of the eye would count it.', 'A CTU counter does the same job when you can use a COUNTER tag.']
},
'toggle': {
  sol: `XIC(Toggle_PB) ONS(PB_Prev) OTE(Toggle_Pulse);\nBST XIC(Toggle_Pulse) XIO(Light) NXB XIO(Toggle_Pulse) XIC(Light) BND OTE(Light);`,
  how: ['Rung 0 makes a one-scan pulse from the button.', 'Rung 1 is a flip-flop: Light = (pulse AND NOT Light) OR (NOT pulse AND Light). Both branches read Light before the OTE writes it, so it flips exactly once.', 'The tempting single rung, BST XIO(Light) OTL(Light) NXB XIC(Light) OTU(Light) BND, fails. The first branch latches Light, and the second branch then sees it on and unlatches it in the same scan.'],
  tags: [{ name: 'Toggle_Pulse', type: 'BOOL', dir: 'int', d: 'One-scan pulse (ladder)' }]
},
'analog-scaling': {
  sol: `BST LES(Raw_Counts,3600) NXB GRT(Raw_Counts,21000) BND OTE(Sensor_Fault);\nXIO(Sensor_Fault) CPT(Pressure_PSI,(Raw_Counts-4000)*150.0/16000.0);\nXIO(Sensor_Fault) LES(Pressure_PSI,0.0) MOV(0.0,Pressure_PSI);\nXIO(Sensor_Fault) GRT(Pressure_PSI,150.0) MOV(150.0,Pressure_PSI);`,
  how: ['Rung 0: two compares in parallel make an OR, giving the fault bit.', 'CPT evaluates a whole expression. The REAL literals keep the fraction.', 'Two clamp rungs follow, and all three math rungs are conditioned on no fault, so the value holds while the signal is bad.']
},
'debounce': {
  sol: `BST XIC(Raw_Input) XIO(Clean_Output) NXB XIO(Raw_Input) XIC(Clean_Output) BND TON(Deb_Tmr,300,0);\nXIC(Deb_Tmr.DN) BST XIC(Raw_Input) OTL(Clean_Output) NXB XIO(Raw_Input) OTU(Clean_Output) BND;`,
  how: ['The branch is an exclusive-OR built from contacts: true while input and output disagree. The TON times only then.', 'When DN, copy the input across: latch if it is on, unlatch if it is off. Next scan they agree, and the TON resets itself.']
},
'hi-alarm': {
  sol: `GRT(Temp_PV,Alarm_SP) TON(Alm_Tmr,2000,0);\nXIC(Alm_Tmr.DN) OTL(Hi_Alarm);\nXIO(Alm_Tmr.DN) CMP(Temp_PV < Alarm_SP - Deadband) OTU(Hi_Alarm);`,
  how: ['A GRT feeding a TON is the delay-on.', 'OTL sets the alarm when the timer is done. OTU clears it below the deadband. CMP is used because the limit is an expression, which GRT/LES can\'t take.', 'Between the two thresholds neither rung fires, so the latched alarm holds. That gap is the hysteresis.']
},
'traffic-light': {
  sol: `XIO(Enable) MOV(0,Step);\nXIC(Enable) EQU(Step,0) MOV(10,Step);\nEQU(Step,10) EQU(Step,Last_Step) XIC(Step_Tmr.DN) MOV(20,Step);\nEQU(Step,20) EQU(Step,Last_Step) XIC(Step_Tmr.DN) MOV(30,Step);\nEQU(Step,30) EQU(Step,Last_Step) XIC(Step_Tmr.DN) MOV(10,Step);\nEQU(Step,10) MOV(4000,Step_Tmr.PRE);\nEQU(Step,20) MOV(5000,Step_Tmr.PRE);\nEQU(Step,30) MOV(2000,Step_Tmr.PRE);\nNEQ(Step,0) EQU(Step,Last_Step) TON(Step_Tmr,4000,0);\nMOV(Step,Last_Step);\nEQU(Step,10) OTE(Red_Lamp);\nEQU(Step,20) OTE(Green_Lamp);\nEQU(Step,30) OTE(Yellow_Lamp);`,
  how: ['Each transition is its own rung: "in step N AND timer done → MOV the next step".', 'Rungs run top to bottom in one scan, so after 10 → 20 the next rung could see step 20 with DN still on and jump again. The EQU(Step,Last_Step) contact blocks a second move in the same scan.', 'The timer is disabled for one scan after every step change, which resets it. The lamps are simple EQU → OTE rungs.']
},
'lead-lag': {
  sol: `GEQ(Wet_Well_Level,70.0) OTL(Lead_Call);\nXIC(Lead_Call) LEQ(Wet_Well_Level,30.0) OTU(Lead_Call) OTE(Swap_Pulse);\nBST XIC(Swap_Pulse) XIO(Lead_Is_Pump2) NXB XIO(Swap_Pulse) XIC(Lead_Is_Pump2) BND OTE(Lead_Is_Pump2);\nGEQ(Wet_Well_Level,85.0) OTL(Lag_Call);\nLEQ(Wet_Well_Level,50.0) OTU(Lag_Call);\nBST XIO(Lead_Is_Pump2) XIC(Lead_Call) NXB XIC(Lead_Is_Pump2) XIC(Lag_Call) BND OTE(Pump1_Run);\nBST XIC(Lead_Is_Pump2) XIC(Lead_Call) NXB XIO(Lead_Is_Pump2) XIC(Lag_Call) BND OTE(Pump2_Run);`,
  how: ['OTL/OTU pairs make each hysteresis call.', 'The rung that unlatches the lead call also pulses Swap_Pulse for that one scan, and a flip-flop rung toggles the lead.', 'Each pump runs on (it is lead AND lead call) OR (it is lag AND lag call), two branches per pump.'],
  tags: [{ name: 'Swap_Pulse', type: 'BOOL', dir: 'int', d: 'One-scan pulse (ladder)' }]
},
'permissive-chain': {
  sol: `MOV(0,Not_Ready_Code);\nXIO(Downstream_Ready) MOV(3,Not_Ready_Code);\nXIO(EStop_OK) MOV(2,Not_Ready_Code);\nXIO(Guard_Closed) MOV(1,Not_Ready_Code);\nXIC(Run_Cmd) EQU(Not_Ready_Code,0) OTE(Conveyor_Run);`,
  how: ['Ladder has no ELSIF, so priority comes from rung order. The last rung to write wins.', 'So the rungs go from lowest priority (3) to highest (1). The guard check runs last and overrides the others.']
},
'falling-edge': {
  sol: `XIC(Door_Prev) XIO(Door_Closed) OTE(Opened_Pulse);\nXIC(Opened_Pulse) ADD(Open_Count,1,Open_Count);\nXIC(Door_Closed) OTE(Door_Prev);`,
  how: ['"Was closed AND is now open" is the falling edge, as an OTE so it lasts exactly one scan.', 'The last rung copies the door state into Door_Prev for next scan. OSF(Storage,Output) is the one-instruction version.']
},
'peak-hold': {
  sol: `BST XIC(Reset_Peaks) NXB XIO(Initialized) BND BST MOV(Value,Peak_Max) NXB MOV(Value,Peak_Min) NXB OTL(Initialized) BND;\nGRT(Value,Peak_Max) MOV(Value,Peak_Max);\nLES(Value,Peak_Min) MOV(Value,Peak_Min);`,
  how: ['Rung 0: on reset or the first scan, load both peaks and latch Initialized. Output branches let one rung drive several outputs.', 'Then a compare-and-move rung for each peak.']
},
'hoa-mode': {
  sol: `MOV(0,Mode);\nXIC(Sel_Auto) MOV(2,Mode);\nXIC(Sel_Hand) MOV(1,Mode);\nXIC(Sel_Hand) XIC(Sel_Auto) MOV(99,Mode);\nEQU(Mode,99) OTE(Switch_Fault);\nBST EQU(Mode,1) NXB EQU(Mode,2) XIC(Auto_Call) BND OTE(Pump_Run);`,
  how: ['Again, rung order sets priority: the fault rung comes last, so it overrides Hand and Auto.', 'The pump rung is a branch: Hand, OR (Auto AND call).']
},
'valve-mismatch': {
  sol: `SUB(Valve_Fbk,Valve_Cmd,Position_Error);\nCMP(ABS(Position_Error) <= 2.0) OTE(In_Tolerance);\nCMP(ABS(Position_Error) > 5.0) OTE(Mismatch);`,
  how: ['SUB computes the signed error.', 'CMP accepts an expression, so ABS can go inside it. Otherwise you would need an ABS instruction into a temp tag first.']
},
'off-delay-fan': {
  sol: `XIC(Heater_On) TOF(Fan_Tmr,30000,0);\nXIC(Fan_Tmr.DN) OTE(Fan_Run);`,
  how: ['TOF is the ladder off-delay: DN goes true with the rung and stays true for PRE ms after the rung goes false.', 'At power-up, before the heater has ever run, DN is false, so the fan stays off.']
},
'staggered-start': {
  sol: `BST XIC(Start_PB) NXB XIC(Seq_Active) BND XIO(Stop_PB) OTE(Seq_Active);\nXIC(Seq_Active) TON(Stagger_Tmr,4000,0);\nXIC(Seq_Active) OTE(Motor1);\nXIC(Seq_Active) GEQ(Stagger_Tmr.ACC,2000) OTE(Motor2);\nXIC(Stagger_Tmr.DN) OTE(Motor3);`,
  how: ['A seal-in rung latches the sequence.', 'One TON: Motor 2 compares its ACC against 2000, and Motor 3 uses DN. Stopping drops the TON rung, which resets ACC for a fresh start.']
},
'run-hours': {
  sol: `XIC(Reset_Counters) BST MOV(0,Run_Seconds) NXB MOV(0,Ms_Accum) NXB MOV(0,Starts) BND;\nXIO(Reset_Counters) XIC(Motor_Running) ADD(Ms_Accum,Scan_Time_ms,Ms_Accum);\nXIO(Reset_Counters) XIC(Motor_Running) BST CPT(Run_Seconds,Run_Seconds + Ms_Accum / 1000) NXB MOD(Ms_Accum,1000,Ms_Accum) BND;\nXIO(Reset_Counters) XIC(Motor_Running) XIO(Run_Prev) ADD(Starts,1,Starts);\nXIC(Motor_Running) OTE(Run_Prev);\nCPT(Run_Hours,Run_Seconds / 3600.0);`,
  how: ['Ladder has no WHILE loop, so the carry uses integer math: whole seconds = Ms_Accum / 1000 (DINT division truncates), and MOD keeps the remainder.', 'The branches run top to bottom, so the CPT reads Ms_Accum before the MOD changes it.']
},
'tank-batch': {
  sol: `XIC(Stop_PB) MOV(0,Step);\nEQU(Step,30) XIO(Level_Low) MOV(0,Step);\nEQU(Step,20) XIC(Mix_Tmr.DN) MOV(30,Step);\nEQU(Step,10) XIC(Level_High) MOV(20,Step);\nEQU(Step,0) XIC(Start_PB) XIO(Stop_PB) MOV(10,Step);\nEQU(Step,20) TON(Mix_Tmr,3000,0);\nEQU(Step,10) OTE(Inlet_Valve);\nEQU(Step,20) OTE(Mixer);\nEQU(Step,30) OTE(Outlet_Valve);`,
  how: ['The transition rungs are in reverse order (30, 20, 10, 0). A step that changes can then only be tested again on the next scan, so one scan never jumps two steps.', 'The mix timer runs only in step 20, so leaving the step resets it.']
},
'jam-detect': {
  sol: `XIC(Jam_Reset) OTU(Jam_Fault);\nXIC(Motor_Run_Cmd) XIO(Jam_Fault) OTE(Motor_Out);\nXIC(Shaft_Prox) ONS(Prox_Prev) OTE(Prox_Edge);\nXIC(Motor_Out) XIO(Prox_Edge) TON(Jam_Tmr,2000,0);\nXIC(Jam_Tmr.DN) BST OTL(Jam_Fault) NXB OTU(Motor_Out) BND;`,
  how: ['The ONS turns each prox pulse into a one-scan edge.', 'The jam TON runs while the motor is on, but each edge opens its rung for one scan, which resets ACC. Two seconds without an edge and DN latches the fault.', 'The last rung also drops Motor_Out in that same scan.'],
  tags: [{ name: 'Prox_Edge', type: 'BOOL', dir: 'int', d: 'One-scan edge (ladder)' }]
},
'lift-position': {
  sol: `SUB(Target_Pos,Actual_Pos,Pos_Error);\nCMP(ABS(Pos_Error) <= 0.5) OTE(In_Position);\nXIC(Enable) GRT(Pos_Error,0.5) OTE(Want_Up);\nXIC(Enable) LES(Pos_Error,-0.5) OTE(Want_Down);\nXIC(Want_Up) XIO(Upper_Limit) OTE(Move_Up);\nXIC(Want_Down) XIO(Lower_Limit) OTE(Move_Down);\nBST XIC(Move_Up) NXB XIC(Move_Down) BND CMP(ABS(Pos_Error) < 10.0) OTE(Slow_Speed);\nBST XIC(Want_Up) XIC(Upper_Limit) NXB XIC(Want_Down) XIC(Lower_Limit) BND OTE(Limit_Fault);`,
  how: ['Intent bits first (Want_Up/Want_Down), then interlocks: each move needs its own limit clear.', 'Slow speed is "either move AND close". The fault is "wants to move into an active limit".']
},
'totalizer': {
  sol: `LES(Flow_GPM,0.5) MOV(0.0,Flow_Clipped);\nGEQ(Flow_GPM,0.5) MOV(Flow_GPM,Flow_Clipped);\nXIC(Reset_Total) MOV(0.0,Total_Gal);\nXIO(Reset_Total) CPT(Total_Gal,Total_Gal + Flow_Clipped * Scan_Time_ms / 60000.0);`,
  how: ['Two complementary compares apply the cutoff.', 'CPT does the integration. The REAL literal 60000.0 keeps the small per-scan amount.']
},
'pump-dry-run': {
  sol: `XIC(Reset_PB) GEQ(Suction_PSI,8.0) OTU(Dry_Run_Trip);\nXIC(Run_Cmd) XIO(Dry_Run_Trip) LES(Suction_PSI,5.0) TON(Low_Tmr,3000,0);\nXIC(Low_Tmr.DN) BST OTL(Dry_Run_Trip) NXB ADD(Trip_Count,1,Trip_Count) BND;\nXIC(Run_Cmd) XIO(Dry_Run_Trip) OTE(Pump_Run);`,
  how: ['Rung 0 is the reset: Reset_PB AND suction at 8 psi or more unlatches the trip.', 'Rung 1: the TON only times while every series condition is true. Any break resets ACC, so a short dip starts over.', 'Rung 2 uses output branches to latch the trip and count it in the same scan. The trip contact in rung 1 then drops the timer, so DN lasts one scan and the ADD runs once.', 'Rung 3 is the starter output, written last so a trip stops the pump straight away.']
},
'parking-counter': {
  how: ['CTU and CTD can share one COUNTER tag. CTU counts up on its rung\'s false → true transition (storage bit .CU), and CTD counts down on its own (.CD).', 'The GRT in front of CTD ignores exits when the lot reads empty, so the count never goes negative.', 'DN is true while ACC ≥ PRE, which gives "lot full" for free. MOV copies ACC out for the display.']
},
'service-timer': {
  how: ['RTO is the retentive timer: it keeps ACC when its rung goes false, so the run time adds up across starts and stops.', 'Only RES clears an RTO. DN stays on after the spindle stops, until maintenance resets it.']
},
'alarm-ack': {
  sol: `XIC(Alarm_Cond) TON(Delay_Tmr,2000,0);\nXIC(Delay_Tmr.DN) OTE(Alarm_Active);\nXIC(Alarm_Active) ONS(Active_Prev) OTL(Unacked);\nXIC(Ack_PB) ONS(Ack_Prev) OTU(Unacked);\nXIC(Alarm_Active) XIC(Unacked) OTE(Horn);\nMOV(0,Alarm_State);\nXIO(Alarm_Active) XIC(Unacked) MOV(3,Alarm_State);\nXIC(Alarm_Active) XIO(Unacked) MOV(2,Alarm_State);\nXIC(Alarm_Active) XIC(Unacked) MOV(1,Alarm_State);`,
  how: ['Rungs 0–1: the TON is the 2 s delay-on, and its DN drives Alarm_Active.', 'Rungs 2–3: an ONS in front of OTL and another in front of OTU make an edge-triggered set/reset latch. Each ONS has its own storage bit.', 'The state rungs write a default of 0, then overwrite it. Each MOV rung checks both bits, so exactly one of them fires.']
},
'burner-lightoff': {
  sol: `XIC(Start_PB) ONS(Start_Prev) OTE(Start_Edge);\nEQU(Step,10) MOV(5000,Step_Tmr.PRE);\nNEQ(Step,10) MOV(3000,Step_Tmr.PRE);\nEQU(Step,Last_Step) BST EQU(Step,10) XIC(Air_Flow_OK) NXB EQU(Step,20) BND TON(Step_Tmr,5000,0);\nMOV(Step,Last_Step);\nEQU(Step,0) XIC(Start_Edge) XIO(Flame_Detected) MOV(10,Step);\nEQU(Step,10) EQU(Step,Last_Step) XIC(Flame_Detected) MOV(99,Step);\nEQU(Step,10) EQU(Step,Last_Step) XIC(Step_Tmr.DN) MOV(20,Step);\nEQU(Step,20) EQU(Step,Last_Step) XIO(Air_Flow_OK) MOV(99,Step);\nEQU(Step,20) EQU(Step,Last_Step) XIC(Step_Tmr.DN) XIC(Flame_Detected) MOV(30,Step);\nEQU(Step,20) EQU(Step,Last_Step) XIC(Step_Tmr.DN) XIO(Flame_Detected) MOV(99,Step);\nEQU(Step,30) EQU(Step,Last_Step) BST XIO(Flame_Detected) NXB XIO(Air_Flow_OK) BND MOV(99,Step);\nEQU(Step,99) EQU(Step,Last_Step) XIC(Reset_PB) XIO(Flame_Detected) MOV(0,Step);\nXIC(Stop_PB) NEQ(Step,99) MOV(0,Step);\nBST EQU(Step,10) NXB EQU(Step,20) NXB EQU(Step,30) NXB EQU(Step,99) BND OTE(Blower_On);\nEQU(Step,20) OTE(Igniter_On);\nBST EQU(Step,20) NXB EQU(Step,30) BND OTE(Pilot_Valve);\nEQU(Step,30) OTE(Main_Valve);\nEQU(Step,99) OTE(Lockout);`,
  how: ['The step timer rung is gated by EQU(Step,Last_Step), and Last_Step is copied on the next rung, so the TON is off for one scan after every step change. That resets it, as in the ST version.', 'Each transition is its own rung. Rungs run top to bottom in one scan, so every transition also checks EQU(Step,Last_Step): once one rung has moved the step, no later rung can move it again that scan. Fault rungs come before timer rungs so they win.', 'The Stop rung sits after all transitions with NEQ(Step,99), so it can never clear a lockout. The output rungs decode Step with parallel EQU branches.']
},
'vfd-control-word': {
  sol: `XIC(Fault_Reset_PB) XIO(Run_Cmd) OTE(Reset_Req);\nXIC(Reset_Req) OTU(Fail_To_Start);\nCLR(Control_Word);\nXIC(Run_Cmd) XIC(Status_Word.0) XIO(Status_Word.3) XIO(Fail_To_Start) OTE(Control_Word.0);\nXIC(Reverse_Sel) OTE(Control_Word.1);\nXIC(Reset_Req) OTE(Control_Word.2);\nMOV(Speed_Ref,Speed_Ref_Out);\nLES(Speed_Ref,0) MOV(0,Speed_Ref_Out);\nGRT(Speed_Ref,6000) MOV(6000,Speed_Ref_Out);\nXIC(Status_Word.1) OTE(Drive_Running);\nXIC(Status_Word.3) OTE(Drive_Faulted);\nXIC(Status_Word.4) OTE(At_Speed);\nXIC(Control_Word.0) XIO(Status_Word.1) TON(Fail_Tmr,2000,0);\nXIC(Fail_Tmr.DN) OTL(Fail_To_Start);`,
  how: ['Rungs 0–1 work out the reset permissive once and use it to unlatch Fail_To_Start.', 'CLR zeroes the whole word, then one OTE per bit writes bits 0–2. XIC(Status_Word.0) style contacts read single bits, so other status bits never matter.', 'The speed clamp is a MOV of the raw value followed by two compare rungs that overwrite it. The later rung wins, as in IF/ELSIF.', 'The TON times "Run bit on but not running". Its DN latches Fail_To_Start, and on the next scan rung 3 drops the Run bit.']
},
'lag-filter': {
  sol: `MOV(Filter_K,K_Used);\nLES(Filter_K,0.0) MOV(0.0,K_Used);\nGRT(Filter_K,1.0) MOV(1.0,K_Used);\nXIO(Input_Bad) XIC(Init_Done) XIO(Reset_Filter) CPT(Filtered_PV,Filtered_PV+K_Used*(Raw_PV-Filtered_PV));\nXIO(Input_Bad) BST XIO(Init_Done) NXB XIC(Reset_Filter) BND BST MOV(Raw_PV,Filtered_PV) NXB OTL(Init_Done) BND;`,
  how: ['Rungs 0–2 clamp K: a MOV of the raw constant, then two compare rungs that overwrite it when it is out of range.', 'Rung 3 is the filter itself in one CPT. It only runs once initialized, without a reset and with a good input.', 'Rung 4 loads the raw value on the first scan or a reset, and latches Init_Done with an output branch. It comes after the filter rung, so on the first scan the filter is skipped and the load wins.']
},
'shift-yield': {
  sol: `XIC(Shift_Change) XIO(Shift_Prev) BST MOV(Good_Count,Last_Shift_Good) NXB MOV(Yield_Pct,Last_Shift_Yield) NXB CLR(Good_Count) NXB CLR(Reject_Count) BND;\nXIC(Shift_Change) OTE(Shift_Prev);\nXIC(Good_Eye) XIO(Good_Prev) ADD(Good_Count,1,Good_Count);\nXIC(Good_Eye) OTE(Good_Prev);\nXIC(Reject_Eye) XIO(Rej_Prev) ADD(Reject_Count,1,Reject_Count);\nXIC(Reject_Eye) OTE(Rej_Prev);\nADD(Good_Count,Reject_Count,Total_Count);\nMOV(0.0,Yield_Pct);\nGRT(Total_Count,0) CPT(Yield_Pct,Good_Count*100.0/Total_Count);`,
  how: ['Rung 0 handles the shift change on the edge (XIC Shift_Change, XIO Shift_Prev), with the two saves before the two clears in one output branch. Rung 1 updates the edge memory after it.', 'Each eye counts with an edge pair and an ADD. The XIC/OTE rung after it stores the eye for next scan.', 'MOV 0.0 first, then a GRT-guarded CPT overwrites it, so the divide only runs when there is something to divide by. The 100.0 keeps the CPT in REAL math.']
},
'rotary-indexer': {
  sol: `XIC(Go_PB) XIO(Go_Prev) OTE(Go_Edge);\nXIC(Go_PB) OTE(Go_Prev);\nXIC(Index_Prox) XIO(Index_Prev) OTE(Index_Edge);\nXIC(Index_Prox) OTE(Index_Prev);\nXIC(Reset_PB) OTU(Jam);\nXIC(Go_Edge) XIO(Moving) XIO(Jam) BST LES(Target,0) NXB GRT(Target,7) BND OTL(Bad_Target);\nXIC(Go_Edge) XIO(Moving) XIO(Jam) LIM(0,Target,7) BST OTU(Bad_Target) NXB MOV(Target,Dest) NXB CPT(Diff,(Target-Table_Pos+8) MOD 8) BND;\nXIC(Go_Edge) XIO(Moving) XIO(Jam) LIM(0,Target,7) LIM(1,Diff,4) OTL(Dir_CW);\nXIC(Go_Edge) XIO(Moving) XIO(Jam) LIM(0,Target,7) GRT(Diff,4) OTU(Dir_CW);\nXIC(Go_Edge) XIO(Moving) XIO(Jam) LIM(0,Target,7) NEQ(Diff,0) OTL(Moving);\nXIC(Moving) XIC(Index_Edge) XIC(Dir_CW) CPT(Table_Pos,(Table_Pos+1) MOD 8);\nXIC(Moving) XIC(Index_Edge) XIO(Dir_CW) CPT(Table_Pos,(Table_Pos+7) MOD 8);\nXIC(Moving) XIC(Index_Edge) EQU(Table_Pos,Dest) OTU(Moving);\nXIC(Moving) XIO(Index_Prox) TON(Jam_Tmr,3000,0);\nXIC(Jam_Tmr.DN) BST OTL(Jam) NXB OTU(Moving) BND;\nXIC(Moving) XIC(Dir_CW) OTE(Motor_CW);\nXIC(Moving) XIO(Dir_CW) OTE(Motor_CCW);\nMOV(0,Steps_To_Go);\nXIC(Moving) XIC(Dir_CW) CPT(Steps_To_Go,(Dest-Table_Pos+8) MOD 8);\nXIC(Moving) XIO(Dir_CW) CPT(Steps_To_Go,(Table_Pos-Dest+8) MOD 8);\nXIO(Moving) XIO(Jam) EQU(Table_Pos,Dest) OTE(In_Position);`,
  how: ['Rungs 0–3 make one-scan pulses for Go and the prox from _Prev bits.', 'The Go rungs all carry the same conditions (Go_Edge, not Moving, not Jam, LIM 0–7 on Target). The CPT works out Diff, the next two rungs set or clear Dir_CW from it, and Moving is latched last, so the XIO(Moving) contacts above still see the table stopped.', 'Two CPT rungs step Table_Pos with MOD 8 wrapping, one per direction, and the next rung unlatches Moving on arrival. The TON times prox-off while moving and its DN latches Jam.', 'Steps_To_Go is a MOV 0 followed by direction-gated CPTs that overwrite it while moving, the ladder version of IF/ELSIF.']
},
'two-hand-control': {
  sol: `XIO(Left_PB) XIO(Right_PB) OTL(Armed);\nBST XIC(Left_PB) NXB XIC(Right_PB) BND TON(Win_Tmr,500,0);\nXIC(Armed) XIC(Left_PB) XIC(Right_PB) XIO(Win_Tmr.DN) BST OTL(Press_Down) NXB OTU(Armed) NXB ADD(Cycle_Count,1,Cycle_Count) BND;\nXIC(Armed) XIC(Win_Tmr.DN) OTU(Armed);\nBST XIO(Left_PB) NXB XIO(Right_PB) BND OTU(Press_Down);`,
  how: ['Rung 0 arms the circuit only with both hands off: two XIO contacts in series.', 'Rung 1 times the window with a TON whose rung is the two buttons in parallel, so it starts with the first hand and resets only when both are off.', 'Rung 2 starts the stroke: armed, both buttons, window not done. One output branch latches Press_Down, unlatches Armed and counts. Rung 3 disarms on a missed window, and rung 4 unlatches the stroke if either button is out (XIO contacts in parallel make an OR).']
},
'sump-pump-down': {
  sol: `GEQ(Level_Pct,70.0) OTL(Demand);\nLEQ(Level_Pct,30.0) OTU(Demand);\nXIC(Demand) XIC(Overload_OK) OTE(Pump_Run);\nXIC(Pump_Run) XIO(Run_Prev) ADD(Pump_Starts,1,Pump_Starts);\nXIC(Pump_Run) OTE(Run_Prev);\nGEQ(Level_Pct,90.0) OTL(High_Alarm);\nLES(Level_Pct,85.0) OTU(High_Alarm);`,
  how: ['Rungs 0 and 1 are the hysteresis: OTL Demand at 70 % or more, OTU it at 30 % or less. Between the two, neither rung fires and the latch holds.', 'Rung 2 drives the starter from the demand and the overload contact in series.', 'Rungs 3 and 4 count starts with an edge pair: XIC Pump_Run, XIO Run_Prev into an ADD, then store Pump_Run for next scan. Rungs 5 and 6 latch and unlatch the high alarm the same way as the demand.']
},
'encoder-rollover': {
  sol: `XIO(Init_Done) BST MOV(Enc_Count,Last_Count) NXB OTL(Init_Done) BND;\nSUB(Enc_Count,Last_Count,Delta);\nGRT(Delta,32767) SUB(Delta,65536,Delta);\nLES(Delta,-32768) ADD(Delta,65536,Delta);\nMOV(Enc_Count,Last_Count);\nBST GRT(Delta,4000) NXB LES(Delta,-4000) BND OTL(Enc_Fault);\nXIO(Enc_Fault) ADD(Total_Counts,Delta,Total_Counts);\nXIC(Home_PB) XIO(Home_Prev) BST CLR(Total_Counts) NXB OTU(Enc_Fault) BND;\nXIC(Home_PB) OTE(Home_Prev);\nCPT(Position_mm,Total_Counts/40.0);`,
  how: ['Rung 0 runs once: with Init_Done still off it copies the count into Last_Count and latches Init_Done, so the first Delta is 0.', 'Rungs 1–4 take the difference, fix the wrap with a GRT/SUB and a LES/ADD (only one of them can be true), then store the count for next scan.', 'Rung 5 latches the fault on a jump bigger than 4000 either way (two compares in parallel make an OR). Rung 6 adds Delta only while not faulted, and it comes after rung 5 so a bad Delta is never added.', 'Rungs 7 and 8 home on the rising edge, clearing the total and the fault. Rung 9 is a CPT with 40.0 so the division is done in REAL.']
},
'ai-wire-break': {
  sol: `BST LES(Raw_mA,3.6) NXB GRT(Raw_mA,21.0) BND OTE(Sig_Bad);\nXIO(Sig_Bad) CPT(Scaled,(Raw_mA-4.0)*12.5);\nLES(Scaled,0.0) MOV(0.0,Scaled);\nGRT(Scaled,200.0) MOV(200.0,Scaled);\nXIO(Sig_Bad) MOV(Scaled,Temp_PV);\nXIC(Sig_Bad) TON(Bad_Tmr,1000,0);\nXIO(Sig_Bad) TON(Good_Tmr,2000,0);\nXIC(Bad_Tmr.DN) OTL(Input_Fault);\nXIC(Good_Tmr.DN) OTU(Input_Fault);\nXIC(Input_Fault) ONS(Fault_Prev) ADD(Fault_Count,1,Fault_Count);`,
  how: ['Rung 0 sets Sig_Bad from two compares in parallel (an OR). Rungs 1–4 scale with a CPT, clamp with LES/MOV and GRT/MOV, and copy into Temp_PV only while the signal is good, so a bad signal leaves Temp_PV alone.', 'Rungs 5 and 6 are two TONs on opposite conditions: XIC Sig_Bad times the fault delay, XIO Sig_Bad times the recovery. A TON resets as soon as its rung goes false.', 'Rungs 7 and 8 latch and unlatch Input_Fault from the two DN bits. Rung 9 counts faults with an ONS so each fault adds 1 once.']
},
'reversing-starter': {
  sol: `BST XIC(Fwd_PB) XIO(Rev_PB) XIO(Motor_Rev) XIO(Coast_Tmr.DN) NXB XIC(Motor_Fwd) BND XIC(OL_OK) XIO(Stop_PB) OTE(Motor_Fwd);\nBST XIC(Rev_PB) XIO(Fwd_PB) XIO(Motor_Fwd) XIO(Coast_Tmr.DN) NXB XIC(Motor_Rev) BND XIC(OL_OK) XIO(Stop_PB) OTE(Motor_Rev);\nBST XIC(Motor_Fwd) NXB XIC(Motor_Rev) BND TOF(Coast_Tmr,3000,0);\nXIC(Coast_Tmr.DN) XIO(Motor_Fwd) XIO(Motor_Rev) OTE(Coasting);`,
  how: ['Rungs 0 and 1 are seal-in circuits. The start branch carries the guards: XIO of the other button, XIO of the other contactor (the electrical interlock) and XIO Coast_Tmr.DN. The seal-in branch is in parallel, and OL_OK and XIO Stop_PB sit in series after the branch so they can always drop the motor.', 'Rung 2 is a TOF fed by either contactor. Its DN bit is on while the motor runs and for 3 s after it stops, so it doubles as the anti-plug lockout.', 'Rung 3 lights the wait lamp: DN on with neither contactor pulled in means stopped but still turning.']
},
'valve-ao-output': {
  sol: `MOV(CV_Pct,Cmd_Used);\nLES(CV_Pct,0.0) MOV(0.0,Cmd_Used);\nGRT(CV_Pct,100.0) MOV(100.0,Cmd_Used);\nBST LES(CV_Pct,0.0) NXB GRT(CV_Pct,100.0) BND OTE(Clamped);\nXIC(Interlock) MOV(0.0,Cmd_Used);\nXIO(Reverse_Act) CPT(Out_mA,4.0+Cmd_Used*16.0/100.0);\nXIC(Reverse_Act) CPT(Out_mA,20.0-Cmd_Used*16.0/100.0);`,
  how: ['Rungs 0–2 clamp: a MOV of the raw value, then two compare rungs that overwrite it when it is out of range.', 'Rung 3 ORs the two out-of-range compares into Clamped. Rung 4 forces 0 % on the interlock, after the clamp, so it always wins.', 'Rungs 5 and 6 scale with a CPT each, picked by XIO and XIC of Reverse_Act, so exactly one writes Out_mA every scan.']
},
'compressor-anti-short-cycle': {
  sol: `LEQ(Pressure_PSI,90.0) OTL(Demand);\nGEQ(Pressure_PSI,110.0) OTU(Demand);\nXIO(Comp_Run) TON(Off_Tmr,5000,0);\nXIC(Comp_Run) TON(Run_Tmr,4000,0);\nXIC(Comp_Run) XIO(Demand) XIC(Run_Tmr.DN) OTU(Comp_Run);\nXIC(Auto_Sel) XIO(Comp_Run) XIC(Demand) XIC(Off_Tmr.DN) BST OTL(Comp_Run) NXB ADD(Starts,1,Starts) BND;\nXIO(Auto_Sel) OTU(Comp_Run);\nXIC(Auto_Sel) XIC(Demand) XIO(Comp_Run) XIO(Off_Tmr.DN) OTE(Restart_Wait);`,
  how: ['Rungs 0 and 1 are the pressure hysteresis: OTL Demand at 90 psi or less, OTU it at 110 psi or more, and between the two the latch holds.', 'Rungs 2 and 3 are two TONs on opposite contacts of Comp_Run. Each one resets the moment the compressor changes state, so Off_Tmr.DN means "off for 5 s" and Run_Tmr.DN means "running for 4 s".', 'Rung 4 stops on no demand once the run time is done. Rung 5 starts and counts in one output branch. A stop in rung 4 cannot be followed by a start in rung 5 in the same scan, because Off_Tmr was reset while the compressor was running.', 'Rung 6 drops the compressor whenever Auto is off, with no timer in the way. Rung 7 lights Restart_Wait.']
},
'comm-heartbeat-watchdog': {
  sol: `NEQ(Remote_HB,Last_HB) OTE(HB_Changed);\nMOV(Remote_HB,Last_HB);\nXIO(HB_Changed) TON(Stale_Tmr,2000,0);\nXIC(Stale_Tmr.DN) OTE(HB_Stale);\nXIC(HB_Stale) XIO(Comm_Fault) BST OTL(Comm_Fault) NXB ADD(Fault_Count,1,Fault_Count) BND;\nXIC(Reset_PB) XIO(HB_Stale) OTU(Comm_Fault);`,
  how: ['Rung 0 uses NEQ, so any change in either direction sets HB_Changed. Rung 1 then copies the value into Last_HB for the next scan. The order matters: compare first, copy second.', 'Rung 2 times with XIO HB_Changed, so the TON resets on every change. Its DN bit drives HB_Stale in rung 3.', 'Rung 4 latches the fault and counts it in one output branch. XIO Comm_Fault makes it true for one scan only. Rung 5 unlatches on reset, but only while the heartbeat is healthy.']
},
'split-range-output': {
  sol: `MOV(0.0,Cool_Pct);\nMOV(0.0,Heat_Pct);\nXIC(Enable) LES(CV_Pct,40.0) CPT(Cool_Pct,(40.0-CV_Pct)*2.5);\nXIC(Enable) GRT(CV_Pct,60.0) CPT(Heat_Pct,(CV_Pct-60.0)*2.5);\nGRT(Cool_Pct,100.0) MOV(100.0,Cool_Pct);\nGRT(Heat_Pct,100.0) MOV(100.0,Heat_Pct);\nXIC(Enable) LIM(40.0,CV_Pct,60.0) OTE(In_Gap);`,
  how: ['Rungs 0 and 1 close both valves every scan. A CPT only writes while its rung is true, so without these rungs a valve would keep its last position.', 'Rungs 2 and 3 open one valve each. LES 40 and GRT 60 cannot both be true, so the valves never overlap.', 'Rungs 4 and 5 clamp a wound-up PID at 100 %. Rung 6 uses LIM, which includes both edges of the gap.']
},
'sorter-divert-queue': {
  sol: `XIC(Reset_PB) OTU(Queue_Full);\nXIC(Eye) XIO(Eye_Prev) MOV(Enc,Front_Enc);\nXIO(Eye) XIC(Eye_Prev) OTE(Box_Out);\nXIC(Eye) OTE(Eye_Prev);\nXIC(Box_Out) SUB(Enc,Front_Enc,Box_Len);\nXIC(Box_Out) GEQ(Box_Len,Long_Min) GEQ(Pending,8) OTL(Queue_Full);\nXIC(Box_Out) GEQ(Box_Len,Long_Min) LES(Pending,8) BST ADD(Enc,Divert_Dist,Queue[Tail]) NXB CPT(Tail,(Tail+1) MOD 8) NXB ADD(Pending,1,Pending) BND;\nGRT(Pending,0) GEQ(Enc,Queue[Head]) OTE(Divert);\nXIC(Divert) BST CPT(Head,(Head+1) MOD 8) NXB SUB(Pending,1,Pending) NXB ADD(Diverted,1,Diverted) BND;`,
  how: ['Rungs 1–3 find the front and back of each box. Eye_Prev is written after both edges have been checked, so each edge lasts one scan.', 'Rung 5 tests for a full queue before rung 6 adds to it. The other way round, the eighth box would fill the queue and then set Queue_Full on the same scan.', 'Rung 6 stores the target at Queue[Tail], then moves Tail on. The branches run top to bottom, so the target is stored before the index changes.', 'Rung 7 fires on GEQ, so a belt that jumps past the target still diverts. Rung 8 removes the target on the same scan, so Divert is a one-scan pulse.']
},
'modbus-dint-words': {
  sol: `XIO(Word_Swap) BST MOV(Reg_A,Hi) NXB MOV(Reg_B,Lo) BND;\nXIC(Word_Swap) BST MOV(Reg_B,Hi) NXB MOV(Reg_A,Lo) BND;\nCPT(Value,Hi*65536 + (Lo AND 16#FFFF));\nCPT(Lo,Write_SP AND 16#FFFF);\nCPT(Hi,(Write_SP - Lo) / 65536);\nXIO(Word_Swap) BST MOV(Hi,Out_A) NXB MOV(Lo,Out_B) BND;\nXIC(Word_Swap) BST MOV(Lo,Out_A) NXB MOV(Hi,Out_B) BND;`,
  how: ['The first two rungs pick the high and low word with XIO / XIC of Word_Swap. MOV from an INT into a DINT sign-extends, just like ST.', 'CPT does the math in one expression. AND 16#FFFF makes the low word unsigned before it is added to the high word × 65536.', 'The split rungs reuse Hi and Lo. Subtracting the low word first makes the divide exact, and the last two rungs put the words out in the same order they came in.']
},
'time-proportioning-ssr': {
  sol: `XIC(Enable) XIO(Cycle_Tmr.DN) TON(Cycle_Tmr,2000,0);\nEQU(Cycle_Tmr.ACC,0) BST CPT(On_Time_ms,TRN(Output_Pct*20.0)) NXB LES(On_Time_ms,200) MOV(0,On_Time_ms) NXB GRT(On_Time_ms,1800) MOV(2000,On_Time_ms) BND;\nXIC(Enable) BST GEQ(On_Time_ms,2000) NXB LES(Cycle_Tmr.ACC,On_Time_ms) BND OTE(SSR_Out);`,
  how: ['Rung 0 is the self-restarting cycle timer: XIO of its own DN drops the rung for one scan after it finishes, which resets the TON.', 'Rung 1 only runs its branches while ACC = 0, at the start of a cycle. The branches run in order, so the LES and GRT limits see the new CPT result, and once LES has set 0 the GRT branch is false.', 'The output rung ORs the always-on case with the ACC compare, so 100 % stays on through the scan where ACC = 2000.']
},
'hpu-oil-temp': {
  sol: `LEQ(Oil_Temp,25.0) OTL(Heater_On);\nGEQ(Oil_Temp,30.0) OTU(Heater_On);\nGEQ(Oil_Temp,50.0) OTL(Cooler_On);\nLEQ(Oil_Temp,45.0) OTU(Cooler_On);\nGEQ(Oil_Temp,65.0) OTL(Over_Temp_Trip);\nXIC(Reset_PB) LES(Oil_Temp,55.0) OTU(Over_Temp_Trip);\nXIC(Run_Cmd) XIO(Over_Temp_Trip) BST XIC(Pump_Run) NXB GEQ(Oil_Temp,15.0) BND OTE(Pump_Run);`,
  how: ['Each band is an OTL rung at one point and an OTU rung at the other. Between the two points neither rung is true, so the latched bit keeps its state, which is the hysteresis.', 'The trip latches at 65 °C. The unlatch rung needs Reset_PB AND LES 55.0, and since the latch rung is above it, a reset while hot can never leave the trip clear.', 'The pump rung is the classic seal-in: a parallel branch of XIC(Pump_Run) around the GEQ 15.0 permissive. The permissive only matters to start the pump, and the series XIC(Run_Cmd) and XIO(Over_Temp_Trip) break the seal.']
},
'merge-alternate': {
  sol: `XIC(A_Release) XIO(A_Ready) BST OTU(A_Release) NXB ADD(Merge_Count,1,Merge_Count) BND;\nXIC(B_Release) XIO(B_Ready) BST OTU(B_Release) NXB ADD(Merge_Count,1,Merge_Count) BND;\nXIO(Run_Cmd) BST OTU(A_Release) NXB OTU(B_Release) BND;\nXIC(Run_Cmd) XIC(Merge_Clear) XIO(A_Release) XIO(B_Release) XIC(A_Ready) BST XIO(B_Ready) NXB XIO(Last_Was_A) BND BST OTL(A_Release) NXB OTL(Last_Was_A) BND;\nXIC(Run_Cmd) XIC(Merge_Clear) XIO(A_Release) XIO(B_Release) XIC(B_Ready) BST OTL(B_Release) NXB OTU(Last_Was_A) BND;`,
  how: ['Rungs 0–1 end a release when its eye clears. OTU and ADD sit in parallel branches, so both see the same rung condition and the count goes up once.', 'Rung 3 is lane A\'s grant: idle and clear in series, then a parallel branch for "B not waiting OR B had the last turn". It latches A_Release and Last_Was_A together.', 'Rung 4 grants B with the same idle contacts. If rung 3 just latched A, XIO(A_Release) is already false here, which is ladder\'s version of ELSIF.']
},
'fan-airflow-proof': {
  sol: `XIC(Reset_PB) XIO(Fan_Start) BST OTU(Proof_Fault) NXB MOV(0,Fault_Code) BND;\nXIC(Fan_Start) XIO(Proof_Fault) OTE(Fan_Run);\nXIO(Fan_Run) OTU(Was_Proven);\nXIC(Fan_Run) XIC(Air_Flow_PS) TON(On_Tmr,1000,0);\nXIC(On_Tmr.DN) OTE(Air_Proven);\nXIC(Air_Proven) OTL(Was_Proven);\nXIC(Fan_Run) XIO(Air_Proven) TON(Prove_Tmr,5000,0);\nXIC(Prove_Tmr.DN) BST OTL(Proof_Fault) NXB XIC(Was_Proven) MOV(2,Fault_Code) NXB XIO(Was_Proven) MOV(1,Fault_Code) BND;\nXIC(Fan_Start) XIO(Proof_Fault) OTE(Fan_Run);\nXIC(Air_Proven) XIC(Fan_Run) OTE(Air_Proven);`,
  how: ['Rung 0 is the reset, with XIO(Fan_Start) in series so it only works with the run request off. Rung 1 works out Fan_Run early so the timer rungs see this scan\'s fault state, and rung 9 repeats it after the trip rung so the starter drops on the same scan the fault latches.', 'The TON on rung 3 is the 1 s on-delay: any break in the switch drops the rung and resets the timer, so a flutter never reaches DN. Air_Proven is a plain OTE of its DN bit.', 'The proof timeout on rung 6 is enabled by XIO(Air_Proven), not by the raw switch, so blips that never prove do not reset it. On rung 7 the two MOV branches carry XIC and XIO of Was_Proven, which is ladder\'s IF / ELSE for the fault code.']
},
'leak-decay-test': {
  sol: `XIC(Start_PB) ONS(Start_Prev) OTE(Start_Edge);\nEQU(Step,10) MOV(5000,Step_Tmr.PRE);\nEQU(Step,20) MOV(2000,Step_Tmr.PRE);\nNEQ(Step,10) NEQ(Step,20) MOV(3000,Step_Tmr.PRE);\nEQU(Step,Last_Step) BST EQU(Step,10) NXB EQU(Step,20) NXB EQU(Step,30) BND TON(Step_Tmr,3000,0);\nMOV(Step,Last_Step);\nEQU(Step,40) LES(Pressure,1.0) MOV(0,Step);\nEQU(Step,30) XIC(Step_Tmr.DN) BST SUB(P_Start,Pressure,Decay) NXB LEQ(Decay,Max_Decay) OTL(Pass) NXB GRT(Decay,Max_Decay) OTL(Fail) MOV(2,Fail_Code) NXB MOV(40,Step) BND;\nEQU(Step,20) XIC(Step_Tmr.DN) BST MOV(Pressure,P_Start) NXB MOV(30,Step) BND;\nEQU(Step,10) BST GEQ(Pressure,Test_PSI) MOV(20,Step) NXB LES(Pressure,Test_PSI) XIC(Step_Tmr.DN) OTL(Fail) MOV(1,Fail_Code) MOV(40,Step) BND;\nEQU(Step,0) XIC(Start_Edge) BST OTU(Pass) NXB OTU(Fail) NXB MOV(0,Fail_Code) NXB MOV(0.0,Decay) NXB MOV(10,Step) BND;\nXIC(Abort_PB) GEQ(Step,10) LEQ(Step,30) OTL(Fail) MOV(3,Fail_Code) MOV(40,Step);\nEQU(Step,10) OTE(Fill_Valve);\nEQU(Step,40) OTE(Vent_Valve);`,
  how: ['Rungs 1–5 are the shared step timer. MOVs load the preset for the current step, and the TON rung carries EQU(Step,Last_Step), which is false for one scan after every step change, so the timer resets. MOV(Step,Last_Step) comes right after it, like the ST.', 'Ladder has no CASE, so each step is a rung starting with EQU(Step,n), in reverse order (40 down to 0). A MOV to the next step lands on a rung that has already run this scan, so the sequence moves one step per scan.', 'On the test rung the branches run top to bottom, so SUB writes Decay before LEQ and GRT judge it. The fill rung uses GEQ and LES branches so only one of "reached pressure" and "timed out" can act. Abort and the valve OTEs come last.']
},
'axis-homing': {
  sol: `XIC(Home_PB) ONS(PB_Prev) EQU(Step,0) BST MOV(10,Step) NXB OTU(Homed) NXB OTU(Home_Fault) BND;\nXIC(Stop_PB) MOV(0,Step);\nNEQ(Step,0) TON(Home_Tmr,10000,0);\nXIC(Home_Tmr.DN) BST MOV(0,Step) NXB OTL(Home_Fault) BND;\nEQU(Step,30) XIC(Home_LS) BST MOV(Enc_Count,Home_Offset) NXB OTL(Homed) NXB MOV(0,Step) BND;\nEQU(Step,20) XIO(Home_LS) MOV(30,Step);\nEQU(Step,10) XIC(Home_LS) MOV(20,Step);\nBST EQU(Step,10) NXB EQU(Step,30) BND OTE(Move_Rev);\nEQU(Step,20) OTE(Move_Fwd);\nBST EQU(Step,20) NXB EQU(Step,30) BND OTE(Slow_Speed);\nXIC(Homed) SUB(Enc_Count,Home_Offset,Position);\nXIO(Homed) MOV(0,Position);`,
  how: ['Rung 0 starts homing with an ONS ahead of EQU(Step,0), so its storage bit tracks the button every scan and a held button gives one start. Stop and the timeout come next, like the ST.', 'The step rungs are in reverse order (30, 20, 10). A MOV to the next step lands on a rung that has already run this scan, so the sequence moves one step per scan, exactly like the CASE.', 'The TON runs while Step is not 0 and resets whenever it returns there. The OTE rungs for the drive come after the step rungs, and Position is a SUB while homed and a MOV of 0 otherwise.']
}
};

const NEW = [
{
  id: 'parking-counter', title: 'Parking lot counter (CTU / CTD)', diff: 'Easy', topics: ['Counters', 'Ladder'], langs: ['ld'],
  desc: `<p>A small lot holds 5 cars. <code>Entry_Eye</code> pulses when a car enters and <code>Exit_Eye</code> pulses when one leaves. Keep the count in the <code>Lot_Count</code> COUNTER, using CTU to count up and CTD to count down.</p>
<ul><li><code>Cars_Inside</code> shows the count.</li><li><code>Lot_Full</code> is on when 5 or more cars are inside.</li><li>Ignore exits when the lot reads empty, so the count never goes negative.</li><li><code>Reset_PB</code> zeroes the count.</li></ul>`,
  tags: [
    { name: 'Entry_Eye', type: 'BOOL', dir: 'in', d: 'Pulses per entering car' },
    { name: 'Exit_Eye', type: 'BOOL', dir: 'in', d: 'Pulses per leaving car' },
    { name: 'Reset_PB', type: 'BOOL', dir: 'in', d: '' },
    { name: 'Cars_Inside', type: 'DINT', dir: 'out', d: '' },
    { name: 'Lot_Full', type: 'BOOL', dir: 'out', d: '' },
    { name: 'Lot_Count', type: 'COUNTER', dir: 'int', d: 'CTU/CTD counter, preset 5' }],
  ldStarter: `XIC(Entry_Eye) CTU(Lot_Count,5,0);\n`,
  hints: ['CTU and CTD can use the same COUNTER tag. Each has its own storage bit (.CU and .CD), so they don\'t interfere.', 'Put GRT(Lot_Count.ACC,0) in front of the CTD.'],
  ld: `XIC(Entry_Eye) CTU(Lot_Count,5,0);\nXIC(Exit_Eye) GRT(Lot_Count.ACC,0) CTD(Lot_Count,5,0);\nXIC(Reset_PB) RES(Lot_Count);\nMOV(Lot_Count.ACC,Cars_Inside);\nXIC(Lot_Count.DN) OTE(Lot_Full);`,
  tests: (() => { const In = [[1, { Entry_Eye: true }], [1, { Entry_Eye: false }]], Out = [[1, { Exit_Eye: true }], [1, { Exit_Eye: false }]]; return [
    { name: 'Fill the lot', steps: [[1, {}], ...In, ...In, ...In, ...In, ...In, ...Out] },
    { name: 'Exit from empty lot, reset', steps: [...Out, ...In, ...In, [1, { Reset_PB: true }], [1, { Reset_PB: false }], ...Out, ...In] },
    { name: 'Long pulses', hidden: true, steps: [[5, { Entry_Eye: true }], [1, { Entry_Eye: false }], [4, { Entry_Eye: true }], [1, { Entry_Eye: false }], [6, { Exit_Eye: true }], [2, { Exit_Eye: false }]] }]; })()
},
{
  id: 'service-timer', title: 'Retentive service timer (RTO)', diff: 'Medium', topics: ['Timers', 'RTO', 'Ladder'], langs: ['ld'],
  desc: `<p>A spindle needs service after <b>10 s</b> of total run time. That's shortened for testing; in real life it would be hours. The run time must add up across starts and stops, so use the <code>Runtime_Tmr</code> TIMER with RTO.</p>
<ul><li><code>Runtime_ms</code> shows the accumulated run time.</li><li><code>Service_Due</code> turns on once it reaches 10 s and stays on, even after the spindle stops.</li><li><code>Service_Reset</code> clears it all.</li></ul><p class="note">Scan time is 500 ms.</p>`,
  tags: [
    { name: 'Spindle_On', type: 'BOOL', dir: 'in', d: '' },
    { name: 'Service_Reset', type: 'BOOL', dir: 'in', d: '' },
    { name: 'Runtime_ms', type: 'DINT', dir: 'out', d: 'Accumulated ms' },
    { name: 'Service_Due', type: 'BOOL', dir: 'out', d: '' },
    { name: 'Runtime_Tmr', type: 'TIMER', dir: 'int', d: 'RTO timer' }],
  ldStarter: `XIC(Spindle_On) RTO(Runtime_Tmr,10000,0);\n`,
  hints: ['An RTO keeps ACC when its rung goes false. Only RES clears it.', 'MOV the timer\'s ACC into Runtime_ms, and use DN for the service flag.'],
  ld: `XIC(Spindle_On) RTO(Runtime_Tmr,10000,0);\nXIC(Service_Reset) RES(Runtime_Tmr);\nMOV(Runtime_Tmr.ACC,Runtime_ms);\nXIC(Runtime_Tmr.DN) OTE(Service_Due);`,
  tests: [
    { name: 'Three runs add up', dt: 500, steps: [[2, {}], [8, { Spindle_On: true }], [4, { Spindle_On: false }], [8, { Spindle_On: true }], [4, { Spindle_On: false }], [8, { Spindle_On: true }], [4, { Spindle_On: false }]] },
    { name: 'Reset after service', dt: 500, steps: [[25, { Spindle_On: true }], [2, { Spindle_On: false }], [1, { Service_Reset: true }], [1, { Service_Reset: false }], [6, { Spindle_On: true }]] },
    { name: 'Short bursts', hidden: true, dt: 500, steps: [[3, { Spindle_On: true }], [1, { Spindle_On: false }], [3, { Spindle_On: true }], [1, { Spindle_On: false }], [3, { Spindle_On: true }], [1, { Spindle_On: false }], [3, { Spindle_On: true }], [1, { Spindle_On: false }], [3, { Spindle_On: true }], [1, { Spindle_On: false }], [3, { Spindle_On: true }], [1, { Spindle_On: false }]] }]
}];

for (const p of PROBLEMS) {
  const L = LADDER[p.id];
  p.langs = p.langs || ['st'];
  if (L && L.sol) { p.ld = L.sol; p.ldHow = L.how; if (L.tags) p.ldTags = L.tags; if (!p.langs.includes('ld')) p.langs.push('ld'); }
}
for (const p of NEW) { p.ldHow = LADDER[p.id].how; p.starter = ''; p.solution = null; PROBLEMS.push(p); }
const rank = { Easy: 0, Medium: 1, Hard: 2 };
PROBLEMS.sort((a, b) => rank[a.diff] - rank[b.diff]);
})();
