const EXPLAIN = {
'case-packer-count': {
  how: ['The pallet clear runs first, so a case that was waiting on a full pallet can close on the same scan the pallet is cleared.', 'Parts are counted on the rising edge of the eye with Eye_Prev, and Eye_Prev is updated every scan outside the IF, so a part that sits in front of the eye counts once.', 'Case_Done is set FALSE at the top of the close logic and TRUE only inside the IF, so it is a one-scan pulse. The test is &gt;=, so a case already past a newly lowered recipe still closes, and Parts_Per_Case &gt; 0 stops a zero recipe from closing an empty case every scan.', 'Pallet_Full is checked right after Case_Count goes up, and Infeed_Run is worked out last, so the infeed stops on the same scan the last case closes.'],
  pitfalls: ['Counting on the level of Part_Eye, so a part that stays in front of the eye for five scans counts five times.', 'Closing the case on Parts_In_Case = Parts_Per_Case. When the recipe drops below the count already in the case, it never closes.', 'Leaving out the Parts_Per_Case &gt; 0 guard, so a recipe of 0 closes an empty case every scan and fills the pallet in a few milliseconds.']
},
'fill-preact-learn': {
  how: ['The start is edge-detected and only accepted in step 0, so a held button cannot restart the filler the moment a fill finishes, and a press mid-fill changes nothing.', 'The TONR is called before the CASE with TimerEnable := (Step = 30). It times only while settling and resets as soon as the step changes, and the CASE leaves step 30 on the scan DN comes on, so the learning runs exactly once per fill.', 'Each CASE branch only moves to the next step. Only one branch runs per scan, so the sequence moves at most one step per scan even if the weight jumps straight past both cutoffs.', 'Preact + 0.5 × error is a gentle correction: overshoot raises the preact, undershoot lowers it, and the gain of 0.5 stops one odd fill swinging it too far. The two IFs clamp it, because Logix ST has no LIMIT. Abort only sets Step to 0, so an aborted fill never reaches the learning code.'],
  pitfalls: ['Starting on the level of Start_PB, so holding the button at the end of a fill starts another one straight away.', 'No clamp, so one big overshoot (a lumpy bag) teaches a preact bigger than the dribble itself, or an impact-heavy fill drives it below zero.', 'Learning on an aborted fill, so a half-full bag that is stopped early pulls the preact down for every fill after it.']
},
'furnace-door-interlock': {
  how: ['Door_Fault and Door_Permit are worked out first, so the solenoid lines can use them by name. Every output is one Boolean assignment, recalculated every scan, so nothing stays on by accident.', 'Each solenoid has three kinds of condition: its own button held, the other button NOT held (both pressed means neither), and its own end limit NOT made, so the valve stops pushing once the door arrives.', 'Closing skips Door_Permit on purpose. An interlock should block the unsafe move (opening hot or while firing), never the move that makes things safe.', 'Heat_Permit uses AND NOT Door_Fault, so a stuck closed switch with the open switch also on can never prove the door shut.'],
  pitfalls: ['Using &lt;= 400.0, which lets the door open at exactly the limit.', 'Leaving out AND NOT of the other button, so pressing both drives both valves.', 'Taking Heat_Permit from Door_Closed_LS alone, so a failed switch lets the burners fire with the door open.']
},
'auto-restart-attempts': {
  how: ['The trip IF is guarded by Fault AND NOT Fault_Prev, so a fault that stays on for many scans counts once. Fault_Prev is updated outside the IF, every scan, so it still tracks while locked out and a fault held through the reset is not counted later.', 'Restart_Tmr is enabled by Tripped AND NOT Fault AND NOT Lockout. A TONR resets the moment its enable drops, so a fault during the delay starts the 5 s over for free.', 'Good_Tmr times Motor_Run, so only real running time counts, and after 10 s clean Attempts goes back to 0: three trips months apart should never lock the pump out. It runs before the trip logic, because on the scan a fault arrives Motor_Run (from last scan) and the DN bit are still on. Clearing after the count would wipe out the new trip.', 'Motor_Run is worked out last from the latched states, so a trip, a lockout or a reset all take effect in the same scan.'],
  pitfalls: ['No edge detection on Fault: a fault held for three scans counts three attempts and locks out on the first trip.', 'Never clearing Attempts after a good run, so a pump that trips once a week locks out by the third week. Or clearing it after the trip count, which erases the trip that ends a good run.', 'Letting Reset_PB clear the lockout while Fault is still on.']
},
'motor-seal-in': {
  how: ['<code>Start_PB OR Motor_Run</code> turns the motor on while Start is pressed, and keeps it on afterwards because the output feeds back into itself. This is the seal-in.', 'Each <code>AND NOT</code> condition after that can break the seal. They sit outside the OR, so Stop and Overload win even while Start is held.', 'It all fits in one assignment because a seal-in is just Boolean algebra.'],
  pitfalls: ['Writing it as an IF/ELSIF that checks Start first, which lets Start beat Stop.', 'Putting Stop inside the OR, as in <code>(Start_PB OR Motor_Run AND NOT Stop_PB)</code>. AND binds tighter than OR, so Start would bypass Stop.']
},
'part-counter': {
  how: ['A rising edge means "TRUE now, FALSE last scan", so compare <code>Part_Sensor</code> with <code>Sensor_Prev</code>.', 'Reset comes first in the IF chain, so while it is held nothing is counted.', 'Copy the sensor into <code>Sensor_Prev</code> on the last line, after it has been used. Next scan it holds this scan\'s value.'],
  pitfalls: ['Updating <code>Sensor_Prev</code> before the comparison, so the edge is never seen.', 'Counting on <code>Part_Sensor</code> alone, which adds one every scan the part blocks the eye.', 'Putting the <code>Sensor_Prev</code> update inside the IF, so it stops tracking while Reset is held.']
},
'toggle': {
  how: ['Detect the rising edge of the button, the same pattern as the part counter.', 'On that one scan only, flip the light with <code>Light := NOT Light;</code>.', 'Store the button state at the end for next scan.'],
  pitfalls: ['Toggling on <code>Toggle_PB</code> directly, which flips the light every scan the button is held.', 'Using two IFs (set if off, clear if on) in the same scan. The second one undoes the first.']
},
'analog-scaling': {
  how: ['Check the fault range first. If the signal is bad, set the fault and leave <code>Pressure_PSI</code> alone so it holds its last good value.', 'Otherwise scale linearly: subtract the raw zero (4000), multiply by the span (150), divide by the raw span (16000).', 'Using <code>150.0</code> instead of <code>150</code> makes the expression REAL, so the fraction is kept. Then clamp to 0–150.'],
  pitfalls: ['All-integer math, <code>(Raw - 4000) * 150 / 16000</code>, truncates. 4100 counts would give 0 instead of 0.9375.', 'Writing Pressure on the fault path as well, which loses the hold-last-good behaviour.']
},
'array-max': {
  how: ['Seed the answer with element 0: <code>Max_Value := Data[0]; Max_Index := 0;</code>.', 'Loop from 1 to 9 and replace the answer whenever an element is strictly greater.', 'Strictly greater (<code>&gt;</code>) means a later tie never replaces the first occurrence.'],
  pitfalls: ['Starting <code>Max_Value</code> at 0. With all-negative data, 0 wins and the answer is wrong.', 'Using <code>&gt;=</code>, which reports the last occurrence instead of the first.', 'Looping <code>TO 8</code> and missing the last element.']
},
'bit-count': {
  how: ['<code>Status_Word.[i]</code> reads bit i as a BOOL. This is Rockwell\'s indirect bit syntax.', 'Loop over all 32 bits and add one to <code>Bits_On</code> for each that is set.', 'Looping from 31 down to 0 means the last bit you record is the lowest one, so you can overwrite <code>Lowest_Bit</code> freely.'],
  pitfalls: ['Treating a negative DINT as having no bits. Bit 31 is the sign bit, so -1 has all 32 set.', 'Looping 0 TO 31 and overwriting <code>Lowest_Bit</code> each time, which gives the highest bit. Either loop down or only set it while it is still -1.']
},
'debounce': {
  how: ['The timer only needs to run while the input disagrees with the output, so <code>TimerEnable := Raw_Input &lt;&gt; Clean_Output</code>.', 'If the input flickers back, the enable drops, TONR resets ACC, and the 300 ms starts over.', 'When DN, copy the input to the output. Next scan they agree, the enable drops, and the timer resets itself, ready for the next change in either direction.'],
  pitfalls: ['<code>TimerEnable := Raw_Input</code> only debounces the rising edge. The output drops instantly when the switch opens.', 'Forgetting to call <code>TONR(Deb_Tmr);</code>. Setting members does nothing until the instruction runs.']
},
'hi-alarm': {
  how: ['The delay is a TONR enabled by <code>Temp_PV &gt; Alarm_SP</code>. Any dip to or below the setpoint resets it.', 'Timer done sets the alarm. Falling below <code>SP − Deadband</code> clears it.', 'The IF/ELSIF gives set priority, and between the two thresholds neither branch runs, so the alarm holds. That gap is the hysteresis.'],
  pitfalls: ['<code>Hi_Alarm := Alm_Tmr.DN;</code> clears the alarm the moment temperature dips below SP, so there is no deadband.', 'Clearing at <code>Temp_PV &lt; Alarm_SP</code> instead of <code>Alarm_SP − Deadband</code>.']
},
'moving-average': {
  how: ['Write each new sample at <code>Write_Idx</code>, then advance it with <code>(Write_Idx + 1) MOD 5</code> so it wraps 4 → 0. That is the ring buffer.', '<code>Count</code> rises to 5 and stays there. Before the buffer fills, slots 0…Count−1 are the valid ones.', 'Sum the first Count slots and divide by Count. REAL division, because Sum is REAL.'],
  pitfalls: ['Dividing by 5 from the start, which gives 2.0 instead of 10.0 for a first sample of 10.', 'Forgetting to reset <code>Sum := 0.0</code> each scan, so it grows forever.', 'Shifting the whole array every scan. It works, but it is the slow approach the problem asks you to avoid.']
},
'bubble-sort': {
  how: ['Copy Data into Sorted first, so the input is untouched.', 'Each outer pass walks neighbours j and j+1 and swaps any pair out of order. After pass i, the largest i+1 values sit at the end.', 'So the inner loop can stop at <code>8 − i</code>. That also guarantees <code>j + 1</code> never goes past 9.'],
  pitfalls: ['Inner loop <code>TO 9</code> reads <code>Sorted[10]</code>, an out-of-range major fault (Type 4, Code 83).', 'A swap without a temp (<code>Sorted[j] := Sorted[j+1]; Sorted[j+1] := Sorted[j];</code>) copies one value over the other.']
},
'traffic-light': {
  how: ['<code>Step</code> is the state. CASE runs only the current step\'s branch, and each branch sets its time and checks for its exit condition.', 'One timer serves every step. It is restarted whenever Step changes: <code>TimerEnable := (Step &lt;&gt; 0) AND (Step = Last_Step)</code> is FALSE for exactly one scan after a transition, which resets ACC.', 'Lamps are written once, from Step, after the CASE. Each lamp has a single assignment, so two can never be on together.'],
  pitfalls: ['Never resetting the timer between steps. DN stays TRUE and the sequence races through every step in consecutive scans.', 'Setting lamps inside the CASE branches and forgetting to turn the previous lamp off.']
},
'ramp-soak': {
  how: ['Disabled: track <code>PV_Temp</code>, so enabling starts from the furnace\'s actual temperature with no bump.', 'Enabled: step size = rate (°C/min) × scan time (ms) ÷ 60000. This is how far the setpoint may move in one scan.', 'Add (or subtract) the step, then check whether it went past the target, and if so set it equal to the target. Logix ST has no MIN/MAX, so this IF is how you clamp. Done is an exact comparison, which works because the clamp lands exactly on the target.'],
  pitfalls: ['Adding the step without clamping, so the setpoint overshoots and oscillates around the target.', 'Integer math in the step size (<code>/ 60000</code>), which rounds small steps to 0, so the ramp never moves.']
},
'lead-lag': {
  how: ['Each call is a hysteresis latch: set at the high level, clear at the low level, and between the two leave it alone.', 'Alternation happens on the falling edge of the lead call: <code>Level &lt;= 30 AND Lead_Call</code> is TRUE for exactly one scan, then the call is cleared.', 'A final IF maps the calls onto the pumps according to <code>Lead_Is_Pump2</code>.'],
  pitfalls: ['Toggling on <code>Level &lt;= 30</code> alone, which flips the lead every scan the well is low.', 'Writing <code>Lead_Call := Level &gt;= 70;</code>, which drops the pump as soon as the level falls below 70. There is no hysteresis.']
},
'first-out': {
  how: ['Ack resets <code>First_Out</code> to −1 before anything else.', 'Each alarm gets its own edge detection, using the matching slot in <code>Alarm_Prev</code>. An edge is recorded only while <code>First_Out = -1</code>, and the ascending loop makes the lowest index win same-scan ties.', 'Updating <code>Alarm_Prev[i]</code> every scan means an alarm that is still active after Ack never shows a new edge until it clears and trips again.'],
  pitfalls: ['Capturing on <code>Alarm_In[i]</code> instead of its rising edge, so a standing alarm grabs First_Out again straight after Ack.', 'Updating <code>Alarm_Prev</code> only inside the IF, so it goes stale.']
},
'permissive-chain': {
  how: ['An IF/ELSIF chain checks permissives in priority order and stops at the first failure. That is exactly "first missing".', 'The ELSE branch means all are healthy, so the code is 0.', 'The run output reuses the code: <code>Run_Cmd AND Not_Ready_Code = 0</code>.'],
  pitfalls: ['Separate IFs for each permissive, where a later one overwrites the code, so you report the last missing instead of the first.']
},
'tank-volume': {
  how: ['Copy the level and pull it back inside 0…height with IF/ELSIF. Logix ST has no LIMIT function.', 'Volume of a cylinder is π r² h. With r = D/2 and m³ × 1000 = litres.', 'Percent full is the clamped level over the height, × 100.'],
  pitfalls: ['Computing the volume from the unclamped level, which gives negative litres or over 100 %.']
},
'array-stats': {
  how: ['First loop: total the ten readings, then average = total ÷ 10.0.', 'Second loop: count readings strictly greater than the average. You cannot do it in one pass, because the average is not known until the end.'],
  pitfalls: ['Not resetting <code>Total</code> and <code>Above_Avg</code> at the start of every scan. Values persist between scans, so they double on the second scan.']
},
'lane-selector': {
  how: ['Clear all four valves first, then turn on at most one. Clear-then-set is the standard way to drive "one of N" outputs.', '<code>(Part_ID - 1) MOD 4</code> maps 1,2,3,4,5… to 0,1,2,3,0…, and adding 1 gives the lane number.', 'Index the valve array with <code>Lane - 1</code>.'],
  pitfalls: ['<code>Part_ID MOD 4</code> without the −1 puts part 4 in lane 0.', 'Not clearing the old valve, so several lanes end up open.']
},
'falling-edge': {
  how: ['A falling edge is "was TRUE, now FALSE": <code>Door_Prev AND NOT Door_Closed</code>.', 'Assign the pulse every scan, so it returns to FALSE on the next scan by itself.', '<code>Door_Prev</code> starts FALSE, so a door that is already open on the first scan is not an edge.'],
  pitfalls: ['Setting the pulse with IF and never clearing it.']
},
'peak-hold': {
  how: ['An <code>Initialized</code> flag replaces the controller\'s first-scan bit. Until it is set, or while Reset is held, both peaks take the current value.', 'After that, compare and replace: above the max is the new max, below the min is the new min.'],
  pitfalls: ['Relying on the default 0.0. Positive data would never pull the minimum up from 0, and negative data would never pull the maximum down.']
},
'hoa-mode': {
  how: ['Test "both contacts made" first, because that is the fault and it must win.', 'Then Hand, then Auto, else Off.', 'The pump is a single expression of Mode, so a fault (99) can never run it.'],
  pitfalls: ['Checking Hand first, so a broken switch with both contacts made reads as Hand and runs the pump.']
},
'valve-mismatch': {
  how: ['Error = feedback − command. <code>ABS</code> turns it into a magnitude, so one comparison covers both directions.', 'Exactly 2.0 is in tolerance (≤). Exactly 5.0 is not a mismatch (&gt;). Between them, both are FALSE.'],
  pitfalls: ['Comparing the signed error, so a valve stuck low never raises Mismatch.', 'Getting ≤ and &lt; the wrong way round at the boundaries.']
},
'linear-search': {
  how: ['Start with "not found" (−1) and a count of 0.', 'Scan all 20 elements. On a match, add one to the count, and record the index only if it is still −1, which keeps the first one.'],
  pitfalls: ['Using EXIT on the first match, which leaves Occurrences stuck at 1.', 'Recording the index on every match, which gives the last occurrence.']
},
'off-delay-fan': {
  how: ['TOFR is the off-delay instruction: DN is TRUE while enabled, and stays TRUE for PRE ms after the enable drops.', 'So the fan is simply <code>Fan_Tmr.DN</code>, with the heater as the enable.', 'If the heater comes back during cool-down, the enable rises again and DN never dropped, so the fan keeps running and the countdown restarts at the next off.'],
  pitfalls: ['Using TONR with <code>TimerEnable := NOT Heater_On</code> and <code>Fan_Run := NOT DN</code>. That runs the fan for 30 s at power-up even though the heater was never on.']
},
'staggered-start': {
  how: ['Start and Stop latch <code>Seq_Active</code>. Stop is checked first, so it wins.', 'One TONR with PRE 4000 runs while the sequence is active. Motor 2 compares ACC ≥ 2000, and Motor 3 uses DN.', 'Stopping disables the timer, which clears ACC, so the next start begins the stagger from zero.'],
  pitfalls: ['Starting all three motors from Start_PB directly, so they drop out when the button is released. Latch first.']
},
'run-hours': {
  how: ['Add the scan time to a DINT millisecond accumulator while running.', 'A WHILE loop moves every full 1000 ms into <code>Run_Seconds</code>, carrying any remainder. It also copes with scan times longer than 1 s.', 'Hours is a display conversion, seconds ÷ 3600.0. The start count is a plain rising edge.'],
  pitfalls: ['Accumulating hours directly in a REAL. A 32-bit REAL can no longer add 0.0000694 h once it reaches a few thousand, so the counter freezes.', '<code>Run_Seconds / 3600</code> as integer division, which shows 0 hours for the first hour.']
},
'rotate-array': {
  how: ['Rotated[i] comes from <code>Data[i + Shift]</code>, wrapped to 0…9.', 'In ST, MOD keeps the sign of the dividend, so −3 MOD 10 = −3.', '<code>((i + Shift) MOD 10 + 10) MOD 10</code> shifts the result into 0…19, then wraps it again, so it is always 0…9.'],
  pitfalls: ['A single MOD, which faults the controller with a negative index when Shift is negative.']
},
'bcd-convert': {
  how: ['Pull out each decimal digit with integer division and MOD: thousands = V / 1000, hundreds = (V / 100) MOD 10, and so on.', 'Each digit goes in its own nibble, so multiply by 16³, 16², 16 and 1 (4096, 256, 16, 1) and add them up.', 'DINT division truncates, which is exactly what digit extraction needs.'],
  pitfalls: ['Multiplying digits by 1000/100/10, which just rebuilds the decimal number.', 'Skipping the range check. 10000 has five digits and overflows four nibbles.']
},
'checksum': {
  how: ['Start both accumulators at 0 every scan.', 'XOR on two DINTs is bitwise, so XOR-ing all bytes gives the XOR check.', 'Sum everything, then MOD 256 keeps the low byte, which is what an 8-bit checksum wraps to.'],
  pitfalls: ['Not resetting the accumulators, so the checksum keeps changing every scan.']
},
'tank-batch': {
  how: ['Stop is handled before the CASE, so it overrides every step.', 'Each step only checks its own exit condition. Mix uses a TONR enabled by <code>Step = 20</code>, so it resets on its own when the step is left.', 'Outputs come from Step after the CASE, and every output is FALSE in idle.'],
  pitfalls: ['Writing outputs inside the CASE branches, so a valve stays open after the step changes.', 'Leaving the mix timer enabled outside step 20, so DN is already TRUE on the next batch and mixing is skipped.']
},
'voting-2oo3': {
  how: ['Median of three: put A and B in order as Hi and Lo. If C is above Hi the median is Hi, if it is below Lo the median is Lo, otherwise it is C. Logix ST has no MIN/MAX, so it is done with IFs.', 'Count how many sensors are above the trip setpoint. Two or more trips the furnace, so one failed sensor can neither cause nor block a trip.', 'Deviation compares each sensor with the median using ABS.'],
  pitfalls: ['Averaging the three instead of taking the median. One sensor failing high drags the average.', 'Tripping on any single sensor (1oo3), which defeats the voting.']
},
'totalizer': {
  how: ['Apply the low-flow cutoff first, so noise around zero (and negative readings) adds nothing.', 'Integrate: each scan adds flow (gal/min) × scan time (ms) ÷ 60000 (ms/min) gallons.', 'Reset zeroes the total.'],
  pitfalls: ['Dividing by an integer 60000, which truncates the per-scan amount to 0.', 'Integrating the raw flow, so the total drifts down when the meter reads slightly negative.']
},
'rate-of-change': {
  how: ['Rate = change since last scan ÷ scan time, scaled to per minute: ΔPV × 60000 ÷ scan_ms.', 'On the first scan there is no previous value, so output 0 and set <code>Have_Prev</code>.', 'Store PV every scan, and alarm on the magnitude with ABS.'],
  pitfalls: ['No first-scan guard. The first rate is computed against 0.0, a huge false spike that trips the alarm at startup.']
},
'drum-sequencer': {
  how: ['One TONR with PRE = step time runs while Run is TRUE.', 'On DN, advance the step with MOD 6 so it wraps, and pulse <code>Reset</code> (set, call TONR, clear) so the next step starts timing straight away.', 'The output word is the table entry for the current step, and <code>Out_Word.0</code> to <code>.2</code> read its bits.'],
  pitfalls: ['Advancing on DN without resetting the timer. DN stays TRUE and the drum spins through a step every scan.']
},
'lift-position': {
  how: ['Work out intent first: want up if the error is &gt; 0.5, want down if it is &lt; −0.5, and only while enabled.', 'Then apply the limits: a move happens only if its own limit is not active. Moving away from a limit is still allowed.', 'Slow speed is "moving AND close". Limit fault is "wants to move into an active limit".'],
  pitfalls: ['Blocking both directions when any limit is active, which strands the lift on the limit.', 'Leaving the move on while in position, so the axis hunts back and forth.']
},
'fifo-queue': {
  how: ['Both buttons act on rising edges, and unload is processed before load.', 'Unload: take <code>Queue[0]</code>, shift slots 1–4 down by one, and decrease Count.', 'Load: write to <code>Queue[Count]</code>, the first empty slot, and increase Count. Full and Empty come from Count.'],
  pitfalls: ['Shifting with <code>Queue[i] := Queue[i - 1]</code> going the wrong way, which overwrites the data you are about to read.', 'Loading when Count = 5, which writes <code>Queue[5]</code> and faults the controller.']
},
'jam-detect': {
  how: ['The jam timer runs while the motor is on, but its enable drops for one scan on every prox rising edge. That resets ACC, so 2 s with no edge is a jam.', 'Stopping the motor also disables the timer, so every start begins fresh.', 'On DN, latch the fault and drop <code>Motor_Out</code> on that same scan. Only Reset clears the fault.'],
  pitfalls: ['Resetting on <code>Shaft_Prox</code> (level) instead of its edge. A pulley that stops with the flag in front of the prox looks alive forever.']
},
'pi-controller': {
  how: ['Auto: the integral grows by Ki × error × dt every scan, and is clamped to 0–100 with an IF/ELSIF. That clamp is the anti-windup.', 'CV = P term + integral, clamped to 0–100. In manual, CV is the operator value, clamped the same way.', 'Manual: CV follows the operator, and the integral is back-calculated as CV − Kp × error, so the first auto scan gives the same CV. That is bumpless transfer.'],
  pitfalls: ['Clamping only CV and not the integral. During a long saturation the integral winds up to thousands, and CV stays at 100 % long after the error reverses.', 'Leaving the integral at 0 in manual, so switching to auto jumps the valve.']
},
'recipe-dosing': {
  how: ['Idle (−1) waits for a Start rising edge, then begins ingredient 0 with Target = Recipe_SP[0].', 'While dosing, close the valve once the weight reaches Target − Preact (the product still falling from the valve lands after it shuts). Then advance, and add the next ingredient to the cumulative Target.', 'After ingredient 3, go back to −1 and set Done. The valves are driven from the active index at the end.'],
  pitfalls: ['Comparing weight against each ingredient\'s own setpoint. The scale reads cumulative weight, so the target must be cumulative too.', 'Starting on the Start level instead of its edge, so holding Start launches a new batch as soon as one finishes.']
},
'shift-register': {
  how: ['On each encoder rising edge, shift the whole track one place downstream, Track[i] := Track[i−1], looping from 11 down to 1.', 'Then load the camera result into Track[0]. The gate reads Track[8], 8 pitches later.', 'Count rejects when a TRUE lands in position 8 during a shift.'],
  pitfalls: ['Looping upwards (1 TO 11). Track[1] gets Track[0], then Track[2] gets the new Track[1], and so on, so one reject smears down the whole array in one shift.']
},
'pump-dry-run': {
  how: ['The TONR enable is the whole condition: pump commanded, not tripped, and suction below 5 psi. When any part goes false the TONR resets, so only one unbroken 3 s dip trips.', 'When DN comes on, the trip latches and the count goes up. Next scan the trip removes the enable, the timer resets, and DN drops, so the count rises only once.', 'The reset checks a higher limit (8 psi) than the trip (5 psi). That gap keeps a pump with marginal suction from being reset straight into another trip.', 'Pump_Run is written last, from Run_Cmd and the trip bit, so a trip stops the pump in the same scan.'],
  pitfalls: ['Timing low suction even when the pump is stopped, which trips a pump that was never running.', 'Resetting on Reset_PB alone, or with the 5 psi limit, so a reset at 6 psi is accepted.', 'Using a retentive timer, so two short dips add up to a trip.']
},
'modbus-crc16': {
  how: ['Start at 16#FFFF and XOR each byte into the low 8 bits of the CRC.', 'Then shift right 8 times. Each time a 1 falls out of bit 0, XOR in 16#A001, the bit-reversed form of the 16#8005 polynomial. Testing CRC.0 before the shift is how you know a 1 is about to fall out.', 'Dividing by 2 is the shift. Subtracting 1 first when bit 0 is set makes every division exact, so there is no rounding question.', 'Split the result with AND 16#FF and / 256, and compare low byte with the first received byte.'],
  pitfalls: ['Looping over all 16 bytes instead of 0 TO Msg_Len − 1, which folds the leftover bytes into the CRC.', 'Swapping the bytes: Modbus sends the low byte first, so CRC_Lo must match Rx_CRC_Lo.', 'Starting the CRC at 0 instead of 16#FFFF, or forgetting to clear the outputs when the length is bad.']
},
'alarm-ack': {
  how: ['The TONR is enabled by the raw condition, so it resets the moment the switch drops. Only an unbroken 2 s on sets Alarm_Active, which is just the timer\'s DN.', 'Unacked is a set/reset latch driven by two one-scan edges: the rising edge of Alarm_Active sets it and the rising edge of Ack_PB clears it. Because both are edges, a held button can\'t swallow a new alarm and a standing alarm can\'t re-set itself after an ack.', 'Unacked is not cleared when the alarm clears, which gives the "cleared but unacknowledged" state 3 that tells the operator something happened while they were away.', 'Alarm_State is a plain decode of the two bits, so the HMI only needs one tag.'],
  pitfalls: ['Acknowledging on the Ack_PB level. An operator leaning on the button (or a stuck button) silently acknowledges every new alarm.', 'Setting Unacked from the Alarm_Active level instead of its edge, so an ack only lasts one scan while the alarm is still active.', 'Clearing Unacked when the alarm returns to normal, which loses state 3.']
},
'burner-lightoff': {
  how: ['One timer serves every step. Its enable includes Step = Last_Step, and Last_Step is updated right after the TONR call, so the enable drops for exactly one scan after any step change. That resets ACC and every step times from zero.', 'In purge the enable also needs Air_Flow_OK. A TONR resets when its enable drops, so a loss of air restarts the purge instead of pausing it.', 'CASE runs one branch per scan, so a step can only advance once per scan. Inside each branch the faults are checked first (ELSIF order), so a fault always wins over a timer.', 'Stop is checked after the CASE with Step <> 99, so it overrides every step except lockout. Outputs are decoded from Step at the end, which keeps each valve tied to exactly the steps in the table.'],
  pitfalls: ['Letting the purge timer keep its time (or keep running) when air flow drops, so the burner lights off without a full purge.', 'Starting on the Start_PB level, so a held button relights the burner as soon as the lockout is reset.', 'Clearing the lockout with Stop, or resetting it while the flame scanner still reports a flame.']
},
'vfd-control-word': {
  how: ['Clearing Control_Word to 0 first and then writing bits 0–2 makes the word a pure function of this scan. Nothing set earlier can stick, and bits 3 and up stay 0.', 'Each status flag is a single-bit read (Status_Word.1 and so on). Warning and internal bits the drive sets don\'t change the decode.', 'Reset_Req is worked out once and used twice, for bit 2 and for clearing Fail_To_Start, so the reset is refused in both places while the run command is on.', 'The fail-to-start TONR is enabled by "commanded but not running", so any running report resets it. Latching Fail_To_Start drops the Run bit, which drops the timer enable on the next scan.'],
  pitfalls: ['Comparing the whole word (Status_Word = 3) instead of testing a bit. It works on the bench and fails as soon as the drive sets a warning bit.', 'Clamping only the top of the speed reference. A negative reference must go out as 0.', 'Sending fault reset (or clearing Fail_To_Start) while Run_Cmd is on, which restarts the conveyor without warning.']
},
'valve-characterization': {
  how: ['The validation loop runs i from 0 TO Num_Points − 2 and compares each X with the one after it. Checking the length first keeps that loop, and every later index, inside ARRAY[0..9].', 'The two clamp branches come before the search, so by the time the WHILE runs the demand is known to lie between the first and last breakpoint, and the loop must stop inside the table.', 'WHILE Demand_Pct > X_Table[i+1] stops at the first segment whose right end reaches the demand, so a value exactly on an inner breakpoint uses the segment to its left. Both segments give the same Y there.', 'The interpolation is a straight line through (X[i], Y[i]) and (X[i+1], Y[i+1]). Every term is REAL, so there is no integer division.'],
  pitfalls: ['Validating or searching all 10 entries instead of the first Num_Points, so leftover junk faults a good table or gets used as a breakpoint.', 'Running the index off the end: with 10 points, X_Table[i+1] at i = 9 is out of bounds and major-faults the controller.', 'Allowing equal X values (≤ instead of &lt; in the check), which divides by zero in the interpolation.']
},
'lag-filter': {
  how: ['Each scan the output moves a fraction K of the way from where it is toward the raw value. Big jumps get cut down and small noise averages out. K = 1 copies the raw value; K near 0 is a heavy filter.', 'K is clamped first because the filter is only stable for 0 ≤ K ≤ 1. Above 1 the output overshoots the raw value every scan, and above 2 it oscillates and grows.', 'Init_Done starts FALSE, so the first good scan loads the raw value directly. Without it the output would ramp up from 0 and could trip a low-level alarm at power-up.', 'Input_Bad wraps the whole update, so a faulted channel freezes the last good value rather than dragging the filter (or a reset) to a garbage reading.'],
  pitfalls: ['Using Filter_K directly. An operator typing 2.0 makes the output swing past the raw value instead of settling.', 'Skipping first-scan initialization, so the filtered value starts at 0 and crawls up to the real level.', 'Letting Reset_Filter load the raw value while the input is bad.']
},
'fault-event-log': {
  how: ['Fault_Word AND NOT Prev_Word finds every bit that is on now but was off last scan, all 32 at once. AND 16#FFFF then drops the status bits so they can never be logged.', 'The FOR loop walks bits 0 to 15 and tests each with New_Faults.[i]. Going low to high means the highest new bit is logged last, so it lands in Log[0].', 'Each log entry pushes the array down with a loop that runs from 7 down to 1, so every slot is copied before it is overwritten. Log[7] simply gets overwritten, which drops the oldest entry.', 'Prev_Word is updated every scan, even during a clear. That is what stops a fault that came on during the clear from being logged later.'],
  pitfalls: ['Shifting the log with an upward loop, which copies Log[0] into every slot.', 'Logging on the bit level instead of its rising edge, so a standing fault fills the log in 8 scans.', 'Forgetting the 16#FFFF mask, so a status bit like bit 20 is logged as fault 21.']
},
'shift-yield': {
  how: ['Each eye gets its own _Prev bit, so a count happens only on the scan the eye turns on. A pack that sits in the beam for 4 scans still counts once.', 'The shift change runs first in the scan. It saves the counts and the yield computed at the end of the last scan (the old shift), then zeroes the counts, so any part on that same scan lands in the new shift.', 'Writing 100.0 makes the multiplication REAL, so the division is REAL too and 2 of 3 gives 66.667. The IF Total_Count &gt; 0 guard keeps an empty shift at 0.0 instead of a divide-by-zero fault.'],
  pitfalls: ['All-DINT math (Good_Count * 100 / Total_Count), which truncates 66.667 to 66.', 'Resetting on the Shift_Change level, so parts that pass while the button is held are wiped.', 'Counting on the eye level, so one slow pack counts once per scan.']
},
'rotary-indexer': {
  how: ['The direction is decided once, at the Go press. (Dest − Table_Pos + 8) MOD 8 is the clockwise distance, always 0–7: 1–4 means clockwise is shorter (or tied), 5–7 means counter-clockwise is.', 'There is no encoder, so position comes from counting rising edges of the station prox, and only while moving. (Table_Pos + 7) MOD 8 is "minus one" without ever going negative, so 0 wraps to 7.', 'The jam TONR is enabled by Moving AND NOT Index_Prox. Every station turns the prox on and resets it, so it only times out when the table stops arriving at stations.', 'Dest is latched at the press, so a Target change in the middle of a move cannot redirect the table, and a Go while moving is ignored.'],
  pitfalls: ['Leaving out the +8: from station 6 to 3, (3 − 6) MOD 8 is −3 in Logix, which looks "short" and sends the table 5 stations the long way.', 'Counting the prox level instead of its rising edge, or counting edges while stopped, so the tracked position drifts from the real table.', 'Reading Target live instead of latching Dest, so a new HMI value mid-move changes where the table stops.']
},
'two-hand-control': {
  how: ['Armed is the anti-repeat memory. Only "both buttons off" sets it, and starting a stroke clears it, so a tied-down button can never take part in a second stroke.', 'The window TONR is enabled by Left_PB OR Right_PB, so it starts with whichever hand goes in first and keeps timing while either is held. If both are in before DN, the stroke starts. If DN comes first, Armed is cleared and the operator has to let go of both and try again.', 'The drop-out is checked last and does not depend on Armed: if either button is not held, Press_Down goes off on that scan. Cycle_Count is added inside the same IF that starts the stroke, so it counts once per stroke.'],
  pitfalls: ['Running the stroke on Left_PB AND Right_PB with no window, so a button taped down lets the press run one-handed.', 'Re-arming when only one button is released, so the operator can hold one button and pump the other.', 'Starting the window when one button is pressed but resetting it while the other is held, so a late hand still gets a stroke.']
},
'zpa-conveyor': {
  how: ['The rule "run if empty or the zone in front is running" only needs the zone in front, so the loop goes from the discharge end (0) toward the infeed (7) and carries Down_Run forward. Each zone reads the result already worked out this scan, so a release ripples back through the whole line in one scan.', 'Releasing stands in for "the zone in front of zone 0 is running". It is set on the rising edge of Release_PB with a carton at zone 0 and cleared as soon as zone 0 goes clear, so one press lets one carton go and the next carton stops at zone 0 even if the button is still held.', 'A faulted zone gives Zone_Run FALSE, so Down_Run is FALSE for the zone behind it and every blocked zone upstream stops there, just as if the faulted zone were full.', 'Run_Word and Accum_Count are zeroed before the loop and built inside it, with Run_Word.[i] writing one bit per zone, so both always describe this scan only.'],
  pitfalls: ['Looping from 7 down to 0 (or reading Zone_Run[i − 1] from last scan), so the restart creeps back one zone per scan and cartons collide.', 'Releasing on the Release_PB level, so holding the button sends every carton off the end.', 'Leaving Releasing set when Enable drops, so zone 0 lets a carton go by itself when the line is re-enabled.']
},
'sump-pump-down': {
  how: ['Demand is set at 70 % or more and cleared at 30 % or less, and nothing touches it in between. So on the way down the pump keeps running through the band, and on the way up it stays off until 70 %. That memory is what stops the motor short-cycling.', 'The overload is ANDed in after the demand, not into it. A trip stops the motor but leaves Demand alone, so the pump picks up again as soon as the overload resets, if the sump still needs it.', 'Pump_Starts counts on the rising edge of Pump_Run, so a pump that runs for many scans counts once, and a restart after an overload counts as a new start.', 'High_Alarm uses the same IF / ELSIF pattern with a 90 % set point and an 85 % clear point, so a level wobbling around 90 % does not chatter the alarm.'],
  pitfalls: ['Writing Pump_Run := Level_Pct &gt;= 70.0 (or adding an ELSE), so the pump stops at 69 % and starts again at 70 %, cycling on every ripple.', 'Clearing Demand when the overload trips, so the pump stays off after the reset even though the sump is still high.', 'Counting starts on the Pump_Run level, which adds one every scan the pump runs.']
},
'encoder-rollover': {
  how: ['Init_Done makes the first scan copy Enc_Count into Last_Count before the subtraction, so the first Delta is 0 instead of the whole raw count.', 'A real move per scan is far smaller than half the counter range. So a raw difference of more than +32767 must be a short move backward across 0, and less than −32768 a short move forward across 65535. Adding or subtracting 65536 turns it into the true move.', 'The fault check runs on the corrected Delta. Once latched, the IF NOT Enc_Fault guard freezes Total_Counts, because after a bad count the car\'s real position is unknown until it is homed. Last_Count still updates every scan, so tracking resumes cleanly after the home.', 'Home runs on the rising edge and after the add, so Position_mm reads exactly 0.0 on the home scan and then follows the car even if the button is held. Dividing by 40.0 makes the result REAL so fractions of a mm are kept.'],
  pitfalls: ['No wrap correction, so crossing 65535 to 0 looks like a 65000-count jump backward (or trips the fault on a normal move).', 'No first-scan reference, so the first Delta is the whole raw count, which either jumps the position or trips the fault at power-up.', 'Homing on the Home_PB level, so the position stays stuck at 0 while the car moves with the button held.']
},
'belt-slip-watchdog': {
  how: ['Pulse_Edge is TRUE for exactly one scan on each rising edge of Speed_Prox. Using it to drop the enable of Pulse_Tmr for that one scan resets the TONR, so the timer always shows how long it has been since the last real movement.', 'Because the reset is on the edge and not the level, a pulley that stops with the target in front of the switch (Speed_Prox stuck on) still lets the watchdog time out and trip.', 'Start_Tmr gives the belt 3 s to get moving before the watchdog is allowed to trip. Both timers are enabled by Motor_Out, so they reset whenever the motor stops, including on a trip.', 'Belt_Slip is latched, and the reset is ANDed with NOT Run_Cmd. Motor_Out is worked out again at the end, so the motor drops on the trip scan and a reset cannot restart the belt while the run request is still on.'],
  pitfalls: ['Resetting the watchdog on the Speed_Prox level, so a pulley stalled with the target in front of the switch never trips.', 'Letting Reset_PB clear the trip while Run_Cmd is on, which restarts a broken belt from the reset button.', 'Only checking pulses after the first pulse arrives, so a belt that never moves at all is never caught.']
},
'vfd-bipolar-ramp': {
  how: ['The target is clamped with IF / ELSIF (Logix ST has no LIMIT) and forced to 0.0 when Run is off, so stopping is just a ramp to a zero target at the decel rate.', 'The rate is picked from the sign of Speed_Ref and the direction of travel: moving away from zero is accelerating, moving toward zero is decelerating. Going from +30 to −30 decelerates to zero first, then accelerates in reverse.', 'Each step is built in New_Ref and then limited twice: the zero stop holds the car at 0.0 for a scan when a decel step would cross zero, and the target clamp makes the last step land exactly on the target, so it never overshoots or hunts.', 'Because the final value is copied from the target, Speed_Ref = Target is an exact REAL comparison, which makes At_Speed reliable.'],
  pitfalls: ['Always using Accel_Rate when the value goes up, so a car slowing down in reverse uses the wrong rate and runs on too long.', 'No target clamp on the last step, so with a setpoint like 25.5 the reference steps past it and chatters around it.', 'Letting a big decel step carry straight through zero, so the drive is told to reverse without ever passing through 0.0.']
},
'ai-wire-break': {
  how: ['Sig_Bad checks the NE43 band first. Temp_PV is only written inside IF NOT Sig_Bad, so on a bad scan nothing touches it and it simply keeps the last good value, from the very first bad scan.', 'Scaling is (mA − 4) × 200 / 16 = (mA − 4) × 12.5. The 3.6–4.0 and 20.0–21.0 mA bands are still good signals, so the IF / ELSIF clamp pins them to 0.0 and 200.0 instead of reading below zero or over range.', 'Bad_Tmr and Good_Tmr are enabled by opposite conditions, so each resets the moment its condition breaks. A glitch shorter than 1 s never faults, and a fault only clears after 2 s of unbroken good signal.', 'Fault_Count uses Fault_Prev to count the rising edge of Input_Fault, so one fault counts once however long it lasts.'],
  pitfalls: ['Scaling without a clamp, so 3.75 mA shows −3.1 °C and 20.5 mA shows 206 °C.', 'Clearing the fault as soon as the signal is good again, so a loose wire makes the fault chatter.', 'Counting faults on the Input_Fault level, which adds one every scan the fault is on.']
},
'tc-median-select': {
  how: ['The gather loop packs only the good readings into Work[0..N−1], so bad thermocouples never reach the sort, the median or the spread.', 'The bubble sort only walks the first N entries. Its loop ends (N − 2 and N − 2 − i) are below the start when N is 0 or 1, so the loops run zero times instead of reading past the good data.', 'After sorting, the median is the middle entry for an odd count and the average of the two middle entries for an even count. The indexes (N − 1) / 2, N / 2 − 1 and N / 2 are exact integer divisions, and dividing by 2.0 keeps the average in REAL.', 'The sorted array also gives the spread for free: Work[N − 1] − Work[0]. With fewer than 2 good readings Zone_Temp is not written, so it holds its last value.'],
  pitfalls: ['Using the average instead of the median, so one thermocouple drifting to 600 °C drags the zone temperature down 50 °C.', 'Sorting all 5 entries, so stale or bad values from Work or TC end up in the middle.', 'Taking Work[N / 2] for an even count instead of averaging the two middle values.']
},
'conveyor-prestart-horn': {
  how: ['Start_Edge is TRUE for one scan per press, because Start_Prev remembers last scan\'s button. That is what stops a held button from restarting the belt after a stop.', 'The line check comes first and wins: on any scan with the e-stop open or Stop pressed, Warning and Conveyor_Run are cleared, and the ELSIF means a start press on that scan is ignored.', 'Warn_Tmr is enabled by Warning, so it times only during the warning. On DN the code clears Warning and latches Conveyor_Run. Dropping Warning also drops the timer enable, which resets the TONR for the next start, and a cancelled warning starts again from zero.', 'Horn is copied from Warning at the end, so it goes off on the same scan the belt starts or the warning is cancelled.'],
  pitfalls: ['Starting on the Start_PB level, so with the button held the belt restarts the moment Stop is released.', 'Not cancelling the warning on an e-stop, so the belt starts by itself 3 s later once the timer finishes.', 'Accepting a start press while Stop is held, so releasing Stop finishes a warning nobody asked for.']
},
'gray-encoder-decode': {
  how: ['Gray code changes one bit per step. To undo it, the top bit is copied and each lower bit is the decoded bit above it XOR the Gray bit, so the loop runs from bit 10 down to bit 0 and each pass reads a bit that is already finished.', 'Masking with 16#0FFF and starting from Bin := 0 keep the status bits (12–15) out of the position. Without that, a status bit adds 4096 or more to the count.', 'All the decoding sits inside IF Valid, so when bit 15 drops nothing writes Position or Angle_Deg and they hold their last good values. 360.0 and 4096.0 are REALs, so the angle keeps its fraction.', 'A window that crosses zero is two pieces, Win_Lo..4095 and 0..Win_Hi, so the test is an OR. A normal window is one piece, so it is an AND. Both are ANDed with Valid.'],
  pitfalls: ['Not masking the status bits, so a set bit 13 makes the position 8192 too big.', 'Using one AND test for every window, so a window like 4000..100 is never true.', 'Writing Position := Position * 360 / 4096 in integers, which throws away the fraction of a degree.']
},
'reversing-starter': {
  how: ['Each direction is a seal-in: a guarded start branch OR the contactor itself, all ANDed with OL_OK AND NOT Stop_PB so a stop or an overload always wins.', 'The start branch checks NOT the other button (both pressed starts nothing), NOT the other contactor (the two can never both be on) and NOT Coast_Tmr.DN (no start while coasting). The seal-in branch skips those checks, so once running the motor ignores the other button.', 'The TOFR is enabled by either contactor. A TOFR\'s DN goes on with its enable and stays on for PRE after the enable drops, so it covers "running" plus 3 s of coast-down, and it is off at power-up.', 'Coasting is DN AND NOT running. Because the start branches read the button level, a button still held when DN drops starts the motor on that scan.'],
  pitfalls: ['No coast-down lockout, so stop then reverse plugs the motor straight into the other direction.', 'Not checking the other button, so pressing both at once pulls in both contactors.', 'Putting the coast check on the seal-in branch too, so the running motor drops out on its own.']
},
'pump-runtime-equalize': {
  how: ['The first loop removes unavailable pumps and counts the rest, so a failed pump frees its slot before any choices are made.', 'Each pass of the k loop makes at most one change: start the best stopped pump when short, or stop the worst running pump when over. Three passes are enough to go from 0 to 3 or 3 to 0 in one scan, and an extra pass with nothing to do changes nothing.', 'The search keeps the first candidate when Best is −1 and only replaces it on a strict &lt; or &gt;, so ties stay on the lower index. The ELSIF means Hours[Best] is never read with Best = −1.', 'Run is only changed by a start or a stop, never by re-ranking all three pumps each scan, so a pump that is running and still needed stays on when the hours change. That is what stops pumps short-cycling.'],
  pitfalls: ['Ranking all three pumps by hours every scan and running the lowest D, which swaps a running pump off the moment another one has fewer hours.', 'Not dropping unavailable pumps first, so a failed pump still counts as running and no spare is started.', 'Not clamping Demand, so a demand of 7 keeps Short on forever and a negative demand is never met.']
},
'valve-ao-output': {
  how: ['Clamp first, into Cmd_Used, so a wound-up PID can never push the signal past 4–20 mA. Clamped compares the raw CV_Pct, not the clamped value.', 'The interlock forces the <i>percent</i> to 0, not the milliamps. The scaling after it then turns 0 % into the right closed signal for either kind of valve.', 'Direct and reverse share the same 16 mA span: 4 + Cmd × 16 / 100, or 20 minus the same amount.'],
  pitfalls: ['No clamp, so 130 % sends 24.8 mA and −5 % sends 3.2 mA, which the card or the valve reads as a wire fault.', 'Forcing Out_mA to 4.0 on the interlock. On a reverse-acting valve 4 mA is fully open.', 'Setting Clamped by comparing Cmd_Used after the clamp, so it can never turn on.']
},
'compressor-anti-short-cycle': {
  how: ['Demand is a set/reset latch on pressure: on at 90 psi or less, off at 110 psi or more, held in between. That gap is the first line of defence against short cycling.', 'Two TONRs on opposite conditions give the minimum off and minimum run times. A TONR resets when its enable drops, so each timer starts from zero every time the compressor changes state.', 'The IF/ELSIF puts Auto first, so switching to Off always stops the motor, even inside the minimum run time. Only one branch runs per scan, so the compressor cannot stop and start again in the same scan.', 'The start is counted in the branch that sets Comp_Run, so it adds 1 once per start, not once per scan of running.'],
  pitfalls: ['No minimum run time, so pressure that jumps to 110 psi right after a start stops the motor after one or two seconds.', 'Starting the off timer only when demand ends, or forgetting it at power-up, so the compressor restarts straight after an Auto off/on or a power cycle.', 'Letting the minimum run time hold the motor on when Auto is switched off.']
},
'comm-heartbeat-watchdog': {
  how: ['HB_Changed compares this scan with last scan using &lt;&gt;, then Last_HB takes the new value. Not-equal catches every change, including the wrap to −32768 and the drop back to 0 after a remote restart.', 'The TONR is enabled by NOT HB_Changed, so every change resets it for one scan and it starts timing again. Its DN bit is therefore exactly "no change for 2 s", which is HB_Stale.', 'IF HB_Stale AND NOT Comm_Fault is true only on the first stale scan, because the same IF sets Comm_Fault. Putting the count there adds 1 per fault, not 1 per scan.', 'The reset is gated by NOT HB_Stale, so an operator cannot clear the fault while the data is still frozen.'],
  pitfalls: ['Testing Remote_HB &gt; Last_HB. The wrap to −32768 or a remote restart to 0 then looks like a frozen heartbeat and trips a false fault.', 'Adding 1 to Fault_Count every scan HB_Stale is on, so one outage counts as dozens of faults.', 'Letting Reset_PB clear Comm_Fault while the heartbeat is still stale, so the fault can be hidden without fixing the link.']
},
'guaranteed-soak': {
  how: ['The start is edge-detected with Start_Prev, so a held start button does not keep clearing Soak_ms. Abort is handled after it, so abort wins in the same scan.', 'The loop starts from "in band" and "zero deviation" and looks at all four TCs: it keeps the largest absolute deviation and clears In_Band if any one is more than Band away. Using &gt; Band (not &gt;=) keeps the edges in band.', 'Soak_ms only grows inside IF Active AND In_Band. Nothing clears it when the load drifts out, so the soak pauses and carries on later. That is what makes it a guaranteed soak.', 'Once Soak_ms reaches Soak_Time × 1000 it is clamped, Soak_Done latches and Active drops, so the clock stops and Done stays on until the next start.'],
  pitfalls: ['Resetting Soak_ms when the load leaves the band (or using a TONR, which resets when its enable drops), so a short dip throws away the soak already done.', 'Starting on the level of Start instead of its rising edge, so holding it clears the soak every scan and the cycle never finishes.', 'Looping 0 TO 2, or using &gt;= Band, so the last thermocouple is ignored or a TC sitting exactly on the band edge counts as out.']
},
'split-range-output': {
  how: ['Both valves start every scan at 0.0. Any case that does not open a valve (the gap, or Enable off) leaves it closed without extra code, and a valve can never keep an old position.', 'Each valve uses 40 % of the PID output for its whole travel, so the slope is 100 / 40 = 2.5. Cooling counts down from 40 and heating counts up from 60, so both are exactly 0 at the edge of the gap.', 'IF / ELSIF means only one valve can ever be written in a scan, so the skid cannot heat and cool together.', 'The branches already keep each position at 0 or above, so only the top needs a clamp. That handles a PID wound past 0 or 100.'],
  pitfalls: ['No clamp, so a wound-up PID at 120 % asks for 150 % steam.', 'Writing the slope as 100 / 40. Those are integers, so Logix gets 2 instead of 2.5 and the valve only reaches 80 %.', 'Only writing the valves inside the IF branches with no reset to 0.0, so a valve stays open after the output moves into the gap or Enable drops.']
},
'sorter-divert-queue': {
  how: ['The eye is edge-detected both ways with Eye_Prev. The rising edge saves the encoder count and the falling edge subtracts it, so the length is in belt counts and is right at any belt speed, even after a stop.', 'The target is worked out once, as the back of the box leaves the eye: Enc + Divert_Dist. From then on that number is all the pusher needs to know about the box.', 'Queue is a ring buffer. New targets go in at Tail and the oldest comes out at Head, and MOD 8 wraps each index from 7 back to 0, so eight slots serve any number of boxes. Pending tells full (8) from empty (0), because Head equals Tail in both cases.', 'Only the oldest target is checked, because boxes reach the pusher in the order they passed the eye. Divert starts each scan FALSE and the target is removed on the scan it fires, so a belt stopped on the target fires once.'],
  pitfalls: ['Storing one target instead of a queue, so a second long box overwrites the first before it reaches the pusher.', 'Firing on Enc = Queue[Head]. If the belt jumps past that count between scans the box is missed, and every box behind it is stuck.', 'Not wrapping Head and Tail, so the ninth long box writes past the end of the array and faults the controller.']
},
'modbus-dint-words': {
  how: ['The IF picks which register is the high word, so the rest of the code only deals with Hi and Lo.', 'An INT sign-extends when it is moved into a DINT, so a low word of 16#86A0 shows up as −31072. AND 16#FFFF strips those extra bits and leaves 0–65535. The high word keeps its sign, and that is what makes the whole 32-bit value signed.', 'Splitting works backwards: Write_SP AND 16#FFFF is the low word, and subtracting it leaves an exact multiple of 65536, so the divide never has to round. Moving Lo into an INT keeps its low 16 bits, which is the bit pattern the meter expects.'],
  pitfalls: ['Adding the low register without masking it, which is off by 65536 whenever the low word is 32768 or more.', 'Hi := Write_SP / 65536. Integer division rounds toward zero, so every negative setpoint that is not a whole multiple of 65536 gets a high word one too big.', 'Handling the swap on the read but forgetting it on the write, so the setpoint goes out in the wrong order.']
},
'time-proportioning-ssr': {
  how: ['Enable AND NOT Cycle_Tmr.DN makes the TONR restart itself: the scan after it finishes, the enable drops, ACC goes to 0 and the next scan starts a new cycle. While Enable is off, the timer just sits at 0.', 'ACC = 0 marks the start of a cycle, so the on-time is taken there and held for the whole cycle. A PID output that moves mid-cycle can\'t chop a pulse short or add a second one.', 'The 200 ms and 1800 ms limits stop pulses too short for the SSR and heater to follow: small ones become off and nearly full ones become always on. The OR On_Time_ms &gt;= 2000 covers the one scan where ACC = 2000, so 100 % stays solid across the rollover.'],
  pitfalls: ['Working out the on-time every scan. Raise the output mid-cycle and the SSR turns back on in the same cycle, or lower it and the pulse is cut off.', 'Leaving out the minimum-pulse limits, so 5 % gives a 100 ms blip each cycle and 95 % a 100 ms gap.', 'SSR_Out := Cycle_Tmr.ACC &lt; On_Time_ms alone, which drops the SSR for a scan at the end of every cycle at 100 %.']
},
'barcode-frame-parse': {
  how: ['Everything sits inside the rising-edge IF, so a message is parsed exactly once and the outputs hold until the next one. The working tags are cleared at the top of each parse so nothing carries over from the last message.', 'The checks run from cheapest to most detailed, and each one is only reached if the ones before passed. Checking Rx_Len first also keeps every index in range: the ETX search never goes past Rx_Data[15], and a frame with no ETX never reaches the digit loops.', 'The ETX search stops at Rx_Len − 1. The buffer is not cleared between messages, so a longer old message can leave an ETX further along; only bytes of this message count.', 'Digits are checked before any are converted, and the 2–10 count rule caps the part number at 9 digits, so Val * 10 can never overflow a DINT. Subtracting 48 turns an ASCII digit into its value, and the check digit is compared against the running Sum MOD 10.'],
  pitfalls: ['Searching for ETX up to Rx_Len (or the whole array), so stale bytes from an older message turn a short, broken frame into a good read.', 'A digit test of &gt; 48 or &lt; 57, or forgetting it, so \'0\' and \'9\' are refused or \':\' and \'/\' slip through as digits 10 and −1.', 'Parsing on the Rx_Done level, so a held trigger re-reads a changed buffer and Read_Count climbs every scan.']
},
'hpu-oil-temp': {
  how: ['Each band is an IF / ELSIF with no ELSE. One point sets the bit, the other clears it, and between them nothing writes it, so the bit remembers which way the temperature came from. That gap is the hysteresis that stops the heater or fan cycling on every small wobble.', 'The trip is the same pattern with a condition on the clear: Reset_PB only works below 55 °C, and because the latch branch comes first, holding reset while the oil is still at 65 °C cannot clear it.', 'The pump rung is a seal-in. Oil_Temp &gt;= 15.0 is only needed while Pump_Run is off, so it acts as a start permissive. Once the pump runs, its own Pump_Run keeps it on through a dip, and the trip or dropping Run_Cmd breaks the seal.'],
  pitfalls: ['Heater_On := Oil_Temp &lt;= 25.0 (or an ELSE that clears it), so the heater is off at 27 °C on the way up and the band does nothing.', 'Making the 15 °C check an interlock (Run_Cmd AND Oil_Temp &gt;= 15.0), which stops a running pump as soon as the oil cools a little.', 'Clearing the trip on Reset_PB alone, so a reset at 60 °C restarts a pump that is still too hot.']
},
'merge-alternate': {
  how: ['The release-end IFs run first. A release clears only when its own eye drops, so Merge_Clear going off as the product moves onto the merge belt does not stop it halfway. The count sits inside the same IF, so each product counts once.', 'The grant IF needs both releases off, and inside it A and B are an IF / ELSIF. Only one branch can run in a scan, so the two lanes can never be released together.', 'A_Ready AND (NOT B_Ready OR NOT Last_Was_A) is the whole priority rule: A goes if it is alone, or if both wait and B had the last turn. Every grant updates Last_Was_A, so ties go A, B, A, B and neither lane starves.'],
  pitfalls: ['A fixed priority (IF A_Ready ... ELSIF B_Ready), so with lane A always busy lane B never gets a turn.', 'Two separate IFs for the grants instead of IF / ELSIF, so a tie releases both lanes into the merge at once.', 'Holding the release with Merge_Clear, so it drops the moment the product starts to fill the merge.']
},
'axis-homing': {
  how: ['Start is a rising edge and only works in step 0, so a held Home_PB starts one homing and nothing more. Starting clears Homed at once, so Position reads 0 while the car is being re-homed.', 'Seek, back off, creep: the fast reverse finds the switch roughly, the slow forward moves just off it, and the slow reverse comes back onto it. The home point is taken on that last, slow edge, so it lands in the same place every time whatever the overshoot of the fast approach.', 'Home_Tmr is enabled by Step &lt;&gt; 0, so it times the whole sequence and resets whenever the sequence returns to 0, whether it finished, faulted or was stopped.', 'The outputs are worked out from Step after the CASE, so a step change and its outputs happen on the same scan, and every way back to 0 turns the drive off.'],
  pitfalls: ['Saving Home_Offset when the switch first comes on in step 10. The fast approach overshoots by a different amount each time, so home moves around.', 'Starting on the level of Home_PB, so a held button restarts homing as soon as it finishes and clears Homed.', 'A timeout timer that is not reset between attempts, so the retry after a fault faults again straight away.']
}
};
if (typeof module !== 'undefined') module.exports = EXPLAIN;
