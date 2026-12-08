# Third-party notices

fluid contains a Rust port of equations and constants from two BSD-licensed
Modelica libraries. It does not include any Modelica source file. The licence
texts below are required by those licences.

## 1. Modelica Buildings Library

- **Component:** Modelica Buildings Library
- **Version:** v14.0.0 (git tag `v14.0.0`, released 2026-10-05)
- **Source:** https://github.com/lbl-srg/modelica-buildings
- **Licence file:** `Buildings/legal.html` at that tag (revised 3-clause BSD
  licence with an added paragraph about Enhancements)
- **Where it is used:** `engine/src/drycoil.rs` (the rated dry coil) and
  `engine/src/air.rs` (dry-air properties). Each ported function carries a
  comment naming its Modelica class and file.

Files whose equations are ported (paths under `Buildings/` in the v14.0.0 tag):

- `Fluid/HeatExchangers/DryCoilEffectivenessNTU.mo`
- `Fluid/HeatExchangers/BaseClasses/PartialEffectivenessNTU.mo`
- `Fluid/HeatExchangers/BaseClasses/PartialEffectiveness.mo`
- `Fluid/HeatExchangers/BaseClasses/HADryCoil.mo`
- `Fluid/HeatExchangers/BaseClasses/epsilon_C.mo`
- `Fluid/HeatExchangers/BaseClasses/epsilon_ntuZ.mo`
- `Fluid/HeatExchangers/BaseClasses/ntu_epsilonZ.mo`
- `Fluid/Types.mo` (`HeatExchangerConfiguration`, `HeatExchangerFlowRegime`)
- `Utilities/Math/Functions/regNonZeroPower.mo`
- `Utilities/Math/Functions/smoothMin.mo`
- `Utilities/Math/Functions/smoothMax.mo`
- `Utilities/Math/Functions/regStep.mo`
- `Utilities/Math/Functions/spliceFunction.mo`
- `Media/Air.mo`
- `Utilities/Psychrometrics/Constants.mo` (`cpAir`)
- `Utilities/Psychrometrics/Functions/density_pTX.mo`

### Licence text (verbatim from `Buildings/legal.html`, v14.0.0)

License

Modelica Buildings Library. Copyright (c) 1998-2026
Modelica Association,
International Building Performance Simulation Association (IBPSA),
The Regents of the University of California, through Lawrence Berkeley National Laboratory
(subject to receipt of any required approvals from the U.S. Dept. of Energy) and
contributors.
All rights reserved.

NOTICE.  This Software was developed under funding from the U.S. Department of Energy and
the U.S. Government consequently retains certain rights.
As such, the U.S. Government has been granted for itself and others acting on its behalf
a paid-up, nonexclusive, irrevocable, worldwide license in the Software
to reproduce, distribute copies to the public, prepare derivative works, and
perform publicly and display publicly, and to permit other to do so.

Redistribution and use in source and binary forms, with or without modification,
are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice,
this list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
this list of conditions and the following disclaimer
in the documentation and/or other materials provided with the distribution.

3. Neither the names of the Modelica Association,
International Building Performance Simulation Association (IBPSA),
the University of California,
Lawrence Berkeley National Laboratory,
U.S. Dept. of Energy,
nor the names of its contributors
may be used to endorse or promote products derived from this software
without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO,
THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED.
IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS
BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION)
HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT,
STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING
IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

You are under no obligation whatsoever to provide any bug fixes, patches,
or upgrades to the features, functionality or performance of the source code
("Enhancements") to anyone; however, if you choose to make your Enhancements
available either publicly, or directly to Lawrence Berkeley National
Laboratory, without imposing a separate written license agreement for such
Enhancements, then you hereby grant the following license: a non-exclusive,
royalty-free perpetual license to install, use, modify, prepare derivative
works, incorporate into other computer software, distribute, and sublicense
such enhancements or derivative works thereof, in binary and source code form.

Note: The license is a revised 3 clause BSD license with an ADDED paragraph
at the end that makes it easy to accept improvements.

## 2. Modelica Standard Library

- **Component:** Modelica Standard Library (MSL)
- **Version:** 4.1.0 (the version the Buildings v14.0.0 library uses)
- **Source:** https://github.com/modelica/ModelicaStandardLibrary
- **Licence file:** `LICENSE` at tag `v4.1.0` (BSD 3-clause)
- **Where it is used:** one constant in `engine/src/air.rs`, the specific gas
  constant of air `R_s = 8.314510 / 0.0289651159`, from
  `Modelica.Media.IdealGases.Common.SingleGasesData.Air`.

### Licence text (verbatim from `LICENSE`, MSL v4.1.0)

BSD 3-Clause License

Copyright (c) 1998-2025, Modelica Association and contributors
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

* Redistributions of source code must retain the above copyright notice, this
  list of conditions and the following disclaimer.

* Redistributions in binary form must reproduce the above copyright notice,
  this list of conditions and the following disclaimer in the documentation
  and/or other materials provided with the distribution.

* Neither the name of the copyright holder nor the names of its
  contributors may be used to endorse or promote products derived from
  this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
