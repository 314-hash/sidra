// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

interface IERC20 {
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 value) external returns (bool);
    function approve(address spender, uint256 value) external returns (bool);
}

interface IUniswapV3Pool {
    function token0() external view returns (address);
    function token1() external view returns (address);
    function swap(
        address recipient,
        bool zeroForOne,
        int256 amountSpecified,
        uint160 sqrtPriceLimitX96,
        bytes calldata data
    ) external returns (int256 amount0, int256 amount1);
}

interface ISwapRouter {
    struct ExactInputParams {
        bytes path;
        address recipient;
        uint256 deadline;
        uint256 amountIn;
        uint256 amountOutMinimum;
    }

    function exactInput(ExactInputParams calldata params)
        external
        payable
        returns (uint256 amountOut);
}

/**
 * @title SidraFlashArbV3
 * @notice Split-Route Multi-Pool Zero-Fee Pinetswap V3 Flash-Swap Arbitrage Aggregator.
 *         Borrows 1 token leg from `poolBuy` with 0% flash-loan fee, then splits the exit
 *         across 1 to 4 parallel V3 exit paths (`sellPaths` + `splitBps` summing to 10000)
 *         inside a single atomic transaction to slash slippage and maximize pure WSDA profit.
 */
contract SidraFlashArbV3 {
    address public owner;
    address public immutable WSDA;
    address public immutable ROUTER;

    mapping(address => bool) public isCaller;
    address private _activePool;

    uint160 internal constant MIN_SQRT_RATIO_PLUS_ONE = 4295128740;
    uint160 internal constant MAX_SQRT_RATIO_MINUS_ONE =
        1461446703485210103287273052203988822378723970341;

    struct CallbackData {
        address caller;
        bool zeroForOne;
        address tokenBorrowed;
        uint256 minProfit;
        address profitRecipient;
        bytes[] sellPaths;
        uint16[] splitBps;
    }

    event SplitFlashArbExecuted(
        address indexed caller,
        address indexed poolBuy,
        address indexed tokenBorrowed,
        uint256 wsdaBorrowed,
        uint256 wsdaReturned,
        uint256 netProfit,
        uint256 legsCount
    );

    event CallerUpdated(address indexed caller, bool allowed);

    modifier onlyOwner() {
        require(msg.sender == owner, "ONLY_OWNER");
        _;
    }

    modifier onlyAuthorized() {
        require(msg.sender == owner || isCaller[msg.sender], "ONLY_AUTHORIZED");
        _;
    }

    constructor(address _wsda, address _router, address[] memory _initialCallers) {
        require(_wsda != address(0) && _router != address(0), "ZERO_ADDR");
        owner = msg.sender;
        WSDA = _wsda;
        ROUTER = _router;
        isCaller[msg.sender] = true;
        for (uint256 i = 0; i < _initialCallers.length; i++) {
            address c = _initialCallers[i];
            if (c != address(0)) {
                isCaller[c] = true;
                emit CallerUpdated(c, true);
            }
        }
    }

    function setCaller(address caller, bool allowed) external onlyOwner {
        require(caller != address(0), "ZERO_ADDR");
        isCaller[caller] = allowed;
        emit CallerUpdated(caller, allowed);
    }

    /**
     * @notice V2-compatible single-path flash-arb entrypoint.
     */
    function executeFlashArb(
        address poolBuy,
        uint256 wsdaAmountIn,
        bytes calldata sellPath,
        uint256 minProfit,
        address profitRecipient
    ) external onlyAuthorized returns (uint256 netProfit) {
        bytes[] memory paths = new bytes[](1);
        paths[0] = sellPath;
        uint16[] memory bps = new uint16[](1);
        bps[0] = 10000;
        return _execute(poolBuy, wsdaAmountIn, paths, bps, minProfit, profitRecipient);
    }

    /**
     * @notice V3 Split-Route Multi-Pool Flash Aggregator entrypoint.
     *         Splits borrowed token across `sellPaths` according to `splitBps` (sum == 10000).
     */
    function executeSplitFlashArb(
        address poolBuy,
        uint256 wsdaAmountIn,
        bytes[] calldata sellPaths,
        uint16[] calldata splitBps,
        uint256 minProfit,
        address profitRecipient
    ) external onlyAuthorized returns (uint256 netProfit) {
        require(sellPaths.length >= 1 && sellPaths.length <= 4, "BAD_LEGS");
        require(sellPaths.length == splitBps.length, "LEN_MISMATCH");

        uint256 sumBps = 0;
        for (uint256 i = 0; i < splitBps.length; i++) {
            require(splitBps[i] > 0, "ZERO_BPS");
            sumBps += splitBps[i];
        }
        require(sumBps == 10000, "BPS_NOT_10000");

        bytes[] memory pathsMem = new bytes[](sellPaths.length);
        uint16[] memory bpsMem = new uint16[](splitBps.length);
        for (uint256 i = 0; i < sellPaths.length; i++) {
            pathsMem[i] = sellPaths[i];
            bpsMem[i] = splitBps[i];
        }

        return _execute(poolBuy, wsdaAmountIn, pathsMem, bpsMem, minProfit, profitRecipient);
    }

    function _execute(
        address poolBuy,
        uint256 wsdaAmountIn,
        bytes[] memory sellPaths,
        uint16[] memory splitBps,
        uint256 minProfit,
        address profitRecipient
    ) internal returns (uint256 netProfit) {
        require(_activePool == address(0), "LOCKED");
        require(
            poolBuy != address(0) &&
                wsdaAmountIn > 0 &&
                wsdaAmountIn <= uint256(type(int256).max),
            "BAD_PARAMS"
        );

        address t0 = IUniswapV3Pool(poolBuy).token0();
        address t1 = IUniswapV3Pool(poolBuy).token1();
        bool zeroForOne;
        address tokenBorrowed;

        if (t0 == WSDA) {
            zeroForOne = true;
            tokenBorrowed = t1;
        } else if (t1 == WSDA) {
            zeroForOne = false;
            tokenBorrowed = t0;
        } else {
            revert("POOL_NOT_WSDA");
        }

        address recipient = profitRecipient == address(0) ? owner : profitRecipient;
        require(recipient != poolBuy && recipient != address(this), "BAD_RECIPIENT");
        uint256 balBefore = IERC20(WSDA).balanceOf(recipient);

        _activePool = poolBuy;
        IUniswapV3Pool(poolBuy).swap(
            address(this),
            zeroForOne,
            int256(wsdaAmountIn),
            zeroForOne ? MIN_SQRT_RATIO_PLUS_ONE : MAX_SQRT_RATIO_MINUS_ONE,
            abi.encode(
                CallbackData({
                    caller: msg.sender,
                    zeroForOne: zeroForOne,
                    tokenBorrowed: tokenBorrowed,
                    minProfit: minProfit,
                    profitRecipient: recipient,
                    sellPaths: sellPaths,
                    splitBps: splitBps
                })
            )
        );
        _activePool = address(0);

        uint256 balAfter = IERC20(WSDA).balanceOf(recipient);
        require(balAfter >= balBefore + minProfit, "INSUFFICIENT_PROFIT");
        netProfit = balAfter - balBefore;
    }

    function uniswapV3SwapCallback(
        int256 amount0Delta,
        int256 amount1Delta,
        bytes calldata data
    ) external {
        require(msg.sender == _activePool && _activePool != address(0), "INVALID_CALLBACK");

        CallbackData memory cb = abi.decode(data, (CallbackData));
        int256 owedDelta = cb.zeroForOne ? amount0Delta : amount1Delta;
        int256 receivedDelta = cb.zeroForOne ? amount1Delta : amount0Delta;
        require(owedDelta > 0 && receivedDelta < 0, "INVALID_DELTA");

        uint256 wsdaOwed = uint256(owedDelta);
        uint256 tokenReceived = uint256(-receivedDelta);

        // Reset and approve router for total received tokens (handles USDT-style & non-bool ERC20s)
        _safeApprove(cb.tokenBorrowed, ROUTER, 0);
        _safeApprove(cb.tokenBorrowed, ROUTER, tokenReceived);

        uint256 wsdaBalBefore = IERC20(WSDA).balanceOf(address(this));
        uint256 remaining = tokenReceived;
        uint256 legs = cb.sellPaths.length;

        for (uint256 i = 0; i < legs; i++) {
            uint256 legIn = (i == legs - 1) ? remaining : (tokenReceived * cb.splitBps[i]) / 10000;
            if (legIn == 0) continue;
            remaining -= legIn;

            ISwapRouter(ROUTER).exactInput(
                ISwapRouter.ExactInputParams({
                    path: cb.sellPaths[i],
                    recipient: address(this),
                    deadline: block.timestamp,
                    amountIn: legIn,
                    amountOutMinimum: 0
                })
            );
        }

        // Clear any residual approval
        _safeApprove(cb.tokenBorrowed, ROUTER, 0);

        uint256 wsdaBalAfter = IERC20(WSDA).balanceOf(address(this));
        require(wsdaBalAfter >= wsdaBalBefore, "WSDA_BALANCE_DROP");
        uint256 totalWsdaOut = wsdaBalAfter - wsdaBalBefore;

        require(totalWsdaOut >= wsdaOwed + cb.minProfit, "NOT_PROFITABLE");
        uint256 netProfit = totalWsdaOut - wsdaOwed;

        // Repay poolBuy in WSDA (0% extra flash fee)
        _safeTransfer(WSDA, msg.sender, wsdaOwed);
        // Route 100% of pure WSDA profit directly to profitRecipient
        if (netProfit > 0) {
            _safeTransfer(WSDA, cb.profitRecipient, netProfit);
        }

        emit SplitFlashArbExecuted(
            cb.caller,
            msg.sender,
            cb.tokenBorrowed,
            wsdaOwed,
            totalWsdaOut,
            netProfit,
            legs
        );
    }

    function _safeApprove(address token, address spender, uint256 amount) internal {
        (bool ok, bytes memory ret) = token.call(abi.encodeWithSelector(IERC20.approve.selector, spender, amount));
        require(ok && (ret.length == 0 || abi.decode(ret, (bool))), "APPROVE_FAIL");
    }

    function _safeTransfer(address token, address to, uint256 amount) internal {
        (bool ok, bytes memory ret) = token.call(abi.encodeWithSelector(IERC20.transfer.selector, to, amount));
        require(ok && (ret.length == 0 || abi.decode(ret, (bool))), "TRANSFER_FAIL");
    }

    function rescueTokens(address token, uint256 amount) external onlyOwner {
        _safeTransfer(token, owner, amount);
    }
}
